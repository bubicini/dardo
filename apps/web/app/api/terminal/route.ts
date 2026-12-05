import { MarketNotRegistered, readTerminal } from "../../r07/live/state";
import { executionMints } from "@adaptive-perps/sdk/market";
import { DEFAULT_MINT } from "../../r07/live/devnet";
import { TCG_MINT, TCG_LIMITS } from "../../r07/live/tcg-pilot";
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
const pilotMode = process.env.DARDO_DEVNET_100X_PILOT === "1" &&
  process.env.DARDO_EXPLICIT_PROFIT_REVIEW === "1";
// Explicit private Devnet pilots only. Candle coverage is not an oracle.
const secondaryMode=process.env.DARDO_PRIVATE_RPC==="1" && process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1" && process.env.DARDO_DEVNET_TCG_PILOT==="1";
const configuredMints = executionMints(process.env.DARDO_EXECUTION_MINTS);
const gateway = upstream && createGateway(upstream, workerRequired || pilotMode || secondaryMode ? async mint => {
  if ((pilotMode && mint === DEFAULT_MINT) || (secondaryMode && mint === TCG_MINT && configuredMints.includes(mint))) {
    try {
      const state = await readTerminal(upstream.connection(AbortSignal.timeout(5000)),null,undefined,new PublicKey(mint));
      if (state.pilot) return state.active && state.oracle.status === "Active" &&
        state.cap >= 1 && Boolean(state.profitPolicy) && state.capital > 0n;
      if (state.secondaryPilot) return state.active && state.oracle.status==="Active" && state.cap<=10 && state.cap>=1 && state.capital>0n && state.oracle.depth>=TCG_LIMITS.minDepth && state.oracle.age>=TCG_LIMITS.minAge && state.oracle.volatility<=TCG_LIMITS.maxVolatility;
      return false;
    } catch { return false; }
  }
  return exposureAvailable(mint);
} : undefined);
function requestedMint(params: URLSearchParams) {
  const mint = params.get("mint") ?? DEFAULT_MINT;
  if (params.getAll("mint").length > 1 || !configuredMints.includes(mint)) throw new Error("Market not configured");
  return new PublicKey(mint);
}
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
  if (params.toString() === "markets=1") {
    return Response.json({ mints: configuredMints }, { headers });
  }
  const raw = params.get("owner");
  const rawSlot = params.get("minContextSlot");
  let owner: PublicKey | null = null;
  let mint: PublicKey;
  let minContextSlot: number | undefined;
  try {
    if ([...params.keys()].some(key => key !== "owner" && key !== "minContextSlot" && key !== "mint") ||
        params.getAll("owner").length > 1 || params.getAll("minContextSlot").length > 1 ||
        (raw !== null && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw))) throw new Error();
    mint = requestedMint(params);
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
    const state = await terminalProtocol.read(upstream.connection(signal), owner, minContextSlot, mint);
    terminalDiagnostics.record("snapshot", "ok", performance.now() - started);
    const age = state.oracle.observed > 0n ? Number(state.clockTime - state.oracle.observed) * 1000 : 0;
    terminalDiagnostics.record("oracle-observation", state.oracle.status.toLowerCase().replace(" ", "_"), age);
    return new Response(encodeTerminal(state), { headers });
  } catch (error) {
    if (error instanceof MarketNotRegistered) return Response.json({ registration: "missing" }, { status: 404, headers });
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
  let mint: PublicKey;
  try {
    const params = request.nextUrl.searchParams;
    if ([...params.keys()].some(key => key !== "mint")) throw new Error();
    mint = requestedMint(params);
  } catch {
    return Response.json({ error: "Invalid execution market." }, { status: 400, headers });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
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
    if (process.env.DARDO_HYBRID_ONLY === "1" && input?.method === "sendTransaction") {
      return Response.json({ jsonrpc: "2.0", id, error: { code: -32000, message: "legacy_submission_disabled" } }, { status: 403, headers });
    }
    const result = await gateway(body, AbortSignal.any([request.signal, AbortSignal.timeout(14_000)]), mint);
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
