import { hybridConfig } from "../config";
import { boundedJson, heliusTransport, isPrivateRequest } from "../../terminal/upstream";
import { configuredGovernor } from "../../../../../../services/market-data/governor.mjs";
import { createHybridRuntime } from "../../../../../../services/hybrid/runtime.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const fail = (status: number) => Response.json({ ok: false, code: "PRIVATE_HYBRID_UNAVAILABLE" }, { status, headers });
const config = hybridConfig();
let handle: ((request: Request) => Promise<Response>) | undefined;
let active = 0;
let windowStart = 0, requests = 0;
function handler() {
  if (!config || !configuredGovernor()) return undefined;
  if (!handle) {
    const upstream = heliusTransport(config.rpc.endpoint, fetch, undefined, 3_200_000);
    handle = createHybridRuntime({ manifest: config.manifest, origin: config.origin, idlBytes: config.idlBytes,
      connectionFor: (signal: AbortSignal) => upstream.connection(signal) });
  }
  return handle;
}
const paths = new Set(["auth/challenge", "auth/verify", "auth/logout", "review/prepare", "review/validate", "review/inventory"]);
export async function POST(request: Request, { params }: { params: Promise<{ action: string[] }> }) {
  if (!config || !isPrivateRequest(request, config.rpc.codespace)) return fail(403);
  const action = (await params).action.join("/");
  if (!paths.has(action) || new URL(request.url).search) return fail(404);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415);
  const now = Date.now();
  if (now - windowStart >= 1000) { requests = 0; windowStart = now; }
  if (active >= 4 || ++requests > 8) return fail(429);
  active++;
  try {
    // Only normalize an origin after the existing private ingress verified it.
    // Never forward arbitrary client headers or a browser-supplied RPC endpoint.
    const origin = request.headers.get("origin");
    if (origin !== config.origin && !(config.origin === config.rpc.codespace && origin === "http://localhost:3000" &&
        new URL(request.headers.get("referer") ?? "http://invalid.invalid").origin === config.origin)) return fail(403);
    const run = handler();
    if (!run) return fail(503);
    const body = await boundedJson(request, 4096, AbortSignal.any([request.signal, AbortSignal.timeout(3000)]));
    return await run(new Request(config.origin + "/api/hybrid/" + action, {
      method: "POST", headers: { origin: config.origin, "content-type": "application/json", cookie: request.headers.get("cookie") ?? "" },
      body: JSON.stringify(body), signal: request.signal,
    }));
  } catch { return fail(503); }
  finally { active--; }
}
