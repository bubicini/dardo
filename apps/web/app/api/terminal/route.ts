import { type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { terminalProtocol } from "../../r07/live/protocol";
import { encodeTerminal } from "../../r07/live/wire";
import { createGateway, validSlot } from "./gateway";
import { exposureAvailable, workerRequired } from "../market-data/worker";
import { terminalDiagnostics } from "./diagnostics";
import { WalletSignatureError } from "../../r07/live/reviewed-wire";
import { boundedJson, heliusTransport, isPrivateRequest, privateRpcConfig, RpcFailure } from "./upstream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const config = privateRpcConfig(process.env);
const upstream = config && heliusTransport(config.endpoint);
const gateway = upstream && createGateway(upstream, workerRequired ? exposureAvailable : undefined);
let active = 0;
let requests = 0, windowStart = Date.now();
const diagnosticRequest = (request: NextRequest) => request.nextUrl.search === "?diagnostics=1";

function checkIngress(request: NextRequest) {
  if (!config || !isPrivateRequest(request, config.codespace)) return 403;
  const now = Date.now();
  if (now - windowStart >= 1000) { requests = 0; windowStart = now; }
  if (active >= 6 || ++requests > 16) return 429;
  return null;
}

export async function GET(request: NextRequest) {
  if (diagnosticRequest(request)) {
    if (!config || !isPrivateRequest(request, config.codespace) ||
        !terminalDiagnostics.allowRead(process.env.DARDO_DIAGNOSTICS_TOKEN, request.headers.get("authorization"))) {
      return new Response(null, { status: 403, headers });
    }
    return Response.json({ events: terminalDiagnostics.read() }, { headers });
  }
  const blocked = checkIngress(request);
  if (blocked === 429) terminalDiagnostics.record("ingress", "local_budget", 0);
  if (blocked || !upstream) return Response.json({ error: "Verified Devnet data is unavailable." }, { status: blocked ?? 503, headers });
  const params = request.nextUrl.searchParams;
  const raw = params.get("owner");
  const rawSlot = params.get("minContextSlot");
  let owner: PublicKey | null = null;
  let minContextSlot: number | undefined;
  try {
    if ([...params.keys()].some(key => key !== "owner" && key !== "minContextSlot") ||
        params.getAll("owner").length > 1 || params.getAll("minContextSlot").length > 1 ||
        (raw !== null && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw))) throw new Error();
    if (raw !== null) owner = new PublicKey(raw);
    if (rawSlot !== null) {
      if (!/^\d{1,16}$/.test(rawSlot) || !validSlot(Number(rawSlot))) throw new Error();
      minContextSlot = Number(rawSlot);
    }
  } catch {
    return Response.json({ error: "Invalid terminal query." }, { status: 400, headers });
  }
  active++;
  const started = performance.now();
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
    const state = await terminalProtocol.read(upstream.connection(signal), owner, minContextSlot);
    terminalDiagnostics.record("snapshot", "ok", performance.now() - started);
    const age = state.oracle.observed > 0n ? Number(state.clockTime - state.oracle.observed) * 1000 : 0;
    terminalDiagnostics.record("oracle-observation", state.oracle.status.toLowerCase().replace(" ", "_"), age);
    return new Response(encodeTerminal(state), { headers });
  } catch (error) {
    terminalDiagnostics.record("snapshot", error instanceof RpcFailure ? error.category : "snapshot_rejected", performance.now() - started);
    return Response.json({ error: "Verified Devnet data is unavailable." }, { status: 503, headers });
  } finally {
    active--;
  }
}

export async function POST(request: NextRequest) {
  if (diagnosticRequest(request)) {
    if (!config || !isPrivateRequest(request, config.codespace) || !terminalDiagnostics.allowPost()) {
      return new Response(null, { status: 403, headers });
    }
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return new Response(null, { status: 400, headers });
    try {
      const body = await boundedJson(request, 256, AbortSignal.any([request.signal, AbortSignal.timeout(1000)]));
      return new Response(null, { status: terminalDiagnostics.accept(body) ? 204 : 400, headers });
    } catch {
      return new Response(null, { status: 400, headers });
    }
  }
  const blocked = checkIngress(request);
  if (blocked === 429) terminalDiagnostics.record("ingress", "local_budget", 0);
  if (blocked || !gateway) return Response.json({ error: "Verified Devnet RPC is unavailable." }, { status: blocked ?? 503, headers });
  if (request.nextUrl.search || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Invalid Devnet RPC request." }, { status: 400, headers });
  }
  active++;
  let id: string | number | null = null;
  let operation = "";
  const started = performance.now();
  try {
    const body = await boundedJson(request, 4_096, AbortSignal.any([request.signal, AbortSignal.timeout(1500)]));
    const input = body as { method?: unknown; params?: { 1?: { sigVerify?: unknown } } } | null;
    if (typeof input?.method === "string") operation = input.method === "simulateTransaction" ?
      (input.params?.[1]?.sigVerify === true ? "signed-simulation" : "unsigned-simulation") : input.method;
    const candidate = (body as { id?: unknown } | null)?.id;
    if (typeof candidate === "string" && /^[\w-]{1,64}$/.test(candidate) || validSlot(candidate)) id = candidate;
    const result = await gateway(body, AbortSignal.any([request.signal, AbortSignal.timeout(14_000)]));
    if (operation === "signed-simulation" || operation === "unsigned-simulation") {
      const failure = (result.result as { value?: { err?: unknown } } | null)?.value?.err;
      terminalDiagnostics.record(operation, failure === null ? "ok" : "simulation_rejected", performance.now() - started);
    }
    return Response.json({ jsonrpc: "2.0", ...result }, { headers });
  } catch (error) {
    const problem = error instanceof RpcFailure ? error : new RpcFailure(-32602, "invalid_parameters");
    terminalDiagnostics.record(operation, error instanceof WalletSignatureError ? "signature" : problem.category, performance.now() - started);
    return Response.json({ jsonrpc: "2.0", id, error: { code: problem.code, message: problem.category } }, { headers });
  } finally {
    active--;
  }
}
