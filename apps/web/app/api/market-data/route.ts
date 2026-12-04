import type { NextRequest } from "next/server";
import { exposureAvailable, workerRequest, workerRequired } from "./worker";
import { isPrivateRequest, privateRpcConfig } from "../terminal/upstream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const key = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const intervals = new Set(["1m", "5m", "15m", "1h", "4h", "1D"]);
const config = privateRpcConfig(process.env);

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (params.has("status")) {
    const mint = params.get("mint") ?? undefined;
    if (params.getAll("status").length !== 1 || params.get("status") !== "1" || params.size !== (mint === undefined ? 1 : 2) || (mint !== undefined && !key.test(mint))) {
      return Response.json({ error: "invalid_query" }, { status: 400, headers });
    }
    return Response.json({ required: workerRequired, open: await exposureAvailable(mint) }, { headers });
  }
  if ([...params.keys()].some(name => !["mint", "interval", "stream", "q", "resolve", "offset", "history", "through"].includes(name) ||
      params.getAll(name).length !== 1)) return Response.json({ error: "invalid_query" }, { status: 400, headers });
  const isCatalog = params.has("q");
  const query = params.get("q") ?? "";
  const mint = params.get("mint");
  const interval = params.get("interval");
  const history = params.get("history") === "1";
  const offset = params.get("offset"), through = params.get("through");
  if ((mint !== null && !key.test(mint)) || (interval !== null && !intervals.has(interval)) || query.length > 44 ||
      (isCatalog && (mint !== null || interval !== null || params.has("stream") || params.has("history"))) ||
      (offset !== null && (!isCatalog || !/^\d{1,7}$/.test(offset))) ||
      (through !== null && (!history || !/^\d{1,14}$/.test(through))) ||
      (params.has("history") && (!history || !mint || params.has("stream"))) ||
      (params.has("resolve") && (!isCatalog || params.get("resolve") !== "1" || !key.test(query)))) {
    return Response.json({ error: "invalid_query" }, { status: 400, headers });
  }
  if (params.has("resolve") && (!config || !isPrivateRequest(request, config.codespace))) {
    return Response.json({ error: "private_lookup_required" }, { status: 403, headers });
  }
  const stream = params.get("stream") === "1";
  if (!workerRequired) {
    if (stream) return new Response(null, { status: 204, headers });
    return Response.json(isCatalog ? { markets: [], state: "stale" } : history ? { mint, coverage: null, trades: [] } :
      { mint, timeframe: interval, state: "stale", candles: [], spot: null, coverage: null, metrics: null }, { headers });
  }
  try {
    const upstream = await workerRequest(isCatalog ? "/catalog" : history ? "/trades" : stream ? "/stream" : "/snapshot", params,
      stream ? request.signal : AbortSignal.any([request.signal, AbortSignal.timeout(params.has("resolve") ? 12_000 : 2500)]));
    const type = upstream.headers.get("content-type") ?? "";
    if (!type.startsWith("application/json") && !type.startsWith("text/event-stream")) throw new Error("bad_feed_type");
    return new Response(upstream.body, { status: upstream.status, headers: { ...headers, "Content-Type": type, "X-Accel-Buffering": "no" } });
  } catch {
    return Response.json({ error: "market_data_unavailable" }, { status: 503, headers });
  }
}
