import { Connection } from "@solana/web3.js";
import { DEVNET_GENESIS } from "../../r07/live/devnet.ts";
import { configuredGovernor } from "../../../../../services/market-data/governor.mjs";
import { terminalDiagnostics } from "./diagnostics.ts";

export class RpcFailure extends Error {
  readonly code: number;
  readonly category: string;

  constructor(code: number, category: string) {
    super(category);
    this.code = code;
    this.category = category;
  }
}

type Call = { method: string; params?: unknown[] };
type Reply = { result: unknown };

const transient = new Map([
  [429, "rate_limited"], [502, "gateway"], [503, "unavailable"], [504, "timeout"], [-32016, "stale_context"],
]);
const reads = new Set([
  "getGenesisHash", "getAccountInfo", "getProgramAccounts", "getMultipleAccounts", "getLatestBlockhash",
  "getBlockHeight", "getSlot", "getMinimumBalanceForRentExemption", "getFeeForMessage", "getSignatureStatuses", "getTransaction",
]);

export function privateRpcConfig(env: NodeJS.ProcessEnv) {
  if (env.DARDO_PRIVATE_RPC !== "1" || env.VERCEL || !env.HELIUS_API_KEY?.trim()) return null;
  const endpoint = new URL("https://devnet.helius-rpc.com/");
  endpoint.searchParams.set("api-key", env.HELIUS_API_KEY.trim());
  const codespace = env.CODESPACES === "true" && /^[a-z0-9-]+$/.test(env.CODESPACE_NAME ?? "")
    && env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN === "app.github.dev"
    ? `https://${env.CODESPACE_NAME}-3000.app.github.dev` : undefined;
  return { endpoint, codespace };
}

export function isPrivateRequest(request: Request, codespace?: string) {
  const host = request.headers.get("host");
  const forwarded = request.headers.get("x-forwarded-host");
  const origin = request.headers.get("origin");
  const codeOrigin = codespace && (host === new URL(codespace).host || forwarded === new URL(codespace).host) ? codespace : undefined;
  const loopbackOrigin = !forwarded || forwarded === host
    ? (/^(127\.0\.0\.1|localhost):[0-9]{2,5}$/.test(host ?? "") ? `http://${host}` : undefined) : undefined;
  if (!codeOrigin && !loopbackOrigin) return false;

  // Codespaces may rewrite the browser Origin to localhost.
  let rewrittenOrigin = false;
  if (request.method === "POST" && codeOrigin &&
      forwarded === new URL(codeOrigin).host &&
      origin === "http://localhost:3000") {
    try {
      rewrittenOrigin =
        new URL(request.headers.get("referer") ?? "").origin === codeOrigin;
    } catch {
      rewrittenOrigin = false;
    }
  }
  return request.headers.get("sec-fetch-site") === "same-origin" &&
    (request.method === "POST" ? Boolean(origin && (origin === loopbackOrigin || origin === codeOrigin || rewrittenOrigin))
      : !origin || origin === loopbackOrigin || origin === codeOrigin);
}

export async function boundedJson(response: { body: ReadableStream<Uint8Array> | null; headers: Headers }, max: number, signal: AbortSignal) {
  if (!response.body || Number(response.headers.get("content-length")) > max) throw new RpcFailure(-32600, "payload_size");
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0, raw = "";
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > max) throw new RpcFailure(-32600, "payload_size");
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode()) as unknown;
  } finally {
    signal.removeEventListener("abort", abort);
    abort();
  }
}

export function budgetCounter(now = Date.now) {
  let last = now(), credits = 120, burst = 12, scan = 3, sentAt = -Infinity;
  return (method: string) => {
    const current = now();
    const elapsed = Math.max(0, current - last) / 1000;
    last = current;
    credits = Math.min(120, credits + elapsed * 2);
    scan = Math.min(3, scan + elapsed);
    burst = Math.min(12, burst + elapsed * 8);
    const cost = ["getProgramAccounts", "getTransaction", "getSignatureStatuses"].includes(method) ? 10 : 1;
    const write = method === "sendTransaction";
    const expensiveScan = method === "getProgramAccounts";
    if (credits < cost || burst < 1 || (expensiveScan && scan < 1) || (write && current - sentAt < 2000)) {
      throw new RpcFailure(429, "local_budget");
    }
    if (expensiveScan) scan--;
    credits -= cost;
    burst--;
    if (write) sentAt = current;
  };
}

export function heliusTransport(endpoint: URL, request: typeof fetch = fetch, budget = budgetCounter(), maxReplyBytes = 850_000) {
  if (!Number.isSafeInteger(maxReplyBytes) || maxReplyBytes < 850_000 || maxReplyBytes > 3_200_000) throw new Error("Invalid RPC response bound");
  const measure = (operation: string, started: number, reason: string) =>
    terminalDiagnostics.record(operation, reason, performance.now() - started);
  let sequence = 0, verifiedAt = -Infinity;
  let genesisFlight: Promise<void> | undefined;

  async function upstream(call: Call, outer?: AbortSignal): Promise<Reply> {
    const started = performance.now();
    const deadline = AbortSignal.timeout(6500);
    const overall = outer ? AbortSignal.any([outer, deadline]) : deadline;
    const attempts = reads.has(call.method) ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      overall.throwIfAborted();
      const fetchStarted = performance.now();
      try {
        const global = configuredGovernor();
        if (global) {
          const denied = global.take(call.method, call.params, 1);
          if (denied) throw new RpcFailure(429, "local_budget");
        } else budget(call.method);
      } catch (error) {
        measure(call.method, fetchStarted, "local_budget");
        throw error;
      }
      let failure: RpcFailure;
      const attemptSignal = AbortSignal.any([overall, AbortSignal.timeout(2000)]);
      let retryAfter = 0;
      let receivedResponse = false;
      try {
        const id = ++sequence;
        const response = await request(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id, method: call.method, params: call.params ?? [] }), cache: "no-store",
          redirect: "error", signal: attemptSignal,
        });
        receivedResponse = true;
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          const hint = response.headers.get("retry-after");
          if (hint && /^\d+$/.test(hint)) retryAfter = Number(hint) * 1000;
          throw new RpcFailure(response.status, transient.get(response.status) ?? "upstream_http");
        }
        const reply = await boundedJson(response, maxReplyBytes, attemptSignal) as {
          jsonrpc?: unknown; id?: unknown; error?: { code?: number }; result?: unknown;
        };
        if (reply?.jsonrpc !== "2.0" || reply.id !== id || (("result" in reply) === ("error" in reply))) {
          throw new RpcFailure(-32603, "invalid_response");
        }
        if ("error" in reply) {
          const code = reply.error?.code;
          if (typeof code !== "number" || !Number.isSafeInteger(code)) throw new RpcFailure(-32603, "invalid_response");
          throw new RpcFailure(code, transient.get(code) ?? "upstream_rpc");
        }
        measure(call.method, fetchStarted, "ok");
        return { result: reply.result };
      } catch (error) {
        failure = error instanceof RpcFailure ? error : attemptSignal.aborted ?
          new RpcFailure(504, "timeout") : !receivedResponse && error instanceof TypeError ?
            new RpcFailure(503, "transport") : new RpcFailure(-32603, "invalid_response");
        measure(call.method, fetchStarted, failure.code === -32002 ? "upstream_preflight" : failure.category);
      }
      const delay = Math.max(retryAfter, 100 * 2 ** attempt + Math.floor(Math.random() * 80));
      if ((!transient.has(failure.code) && failure.category !== "transport") || attempt + 1 >= attempts ||
          overall.aborted || performance.now() - started + delay >= 6300) throw failure;
      await new Promise<void>(resolve => setTimeout(resolve, delay));
    }
    throw new RpcFailure(503, "unavailable");
  }

  async function verifyCluster() {
    if (performance.now() - verifiedAt < 30_000) return;
    genesisFlight ??= (async () => {
      const { result } = await upstream({ method: "getGenesisHash" });
      if (result !== DEVNET_GENESIS) throw new RpcFailure(-32000, "wrong_cluster");
      verifiedAt = performance.now();
    })().finally(() => { genesisFlight = undefined; });
    await genesisFlight;
  }

  async function call(body: Call, signal?: AbortSignal) {
    await verifyCluster();
    if (body.method === "getGenesisHash") return { result: DEVNET_GENESIS };
    return upstream(body, signal);
  }

  function connection(signal?: AbortSignal) {
    return new Connection("http://127.0.0.1:1", {
      commitment: "confirmed", disableRetryOnRateLimit: true,
      fetch: async (_url, options) => {
        const body = JSON.parse(String(options?.body));
        const reply = await call({ method: body.method, params: body.params }, signal);
        return Response.json({ jsonrpc: "2.0", id: body.id, ...reply });
      },
    });
  }

  return { call, connection };
}
