import { hybridConfig } from "../config";
import { boundedJson, heliusTransport, isPrivateRequest } from "../../terminal/upstream";
import { configuredGovernor } from "../../../../../../services/market-data/governor.mjs";
import { openOwnerSubmission, openMultivenueOwnerSubmission } from "../../../../../../services/hybrid/owner-submission.mjs";
import { pilotOpeningReady } from "../../../../../../services/hybrid/pilot-health.mjs";
import { createHybridRuntime, createHybridMultivenueReviewRuntime, createHybridMultivenueExecutionRuntime } from "../../../../../../services/hybrid/runtime.mjs";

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
    const execution=config.execution;
    const sendExact=async(wire:Uint8Array,options:{skipPreflight:boolean;preflightCommitment:string;maxRetries:number;minContextSlot:number},signal?:AbortSignal)=>{
      signal?.throwIfAborted();
      if(options.skipPreflight!==false||options.maxRetries!==0||options.preflightCommitment!=="confirmed"||!config.execution?.assertArmed())throw Error("Owner execution disarmed");
      const reply=await upstream.call({method:"sendTransaction",params:[Buffer.from(wire).toString("base64"),{...options,encoding:"base64"}]},signal);
      if(typeof reply.result!=="string")throw Error("Submission response unknown");return reply.result;
    };
    const common={manifest:config.manifest,origin:config.origin,idlBytes:config.idlBytes,connectionFor:(signal:AbortSignal)=>upstream.connection(signal)};
    if(config.revision===4){
      if(execution){
        const openingReady=execution.openingReady;
        if(!openingReady)throw Error("Multivenue opening readiness missing");
        const ownerSubmission=openMultivenueOwnerSubmission({manifest:config.manifest,path:execution.journalPath,approval:execution.approval,assertArmed:execution.assertArmed,assertOpeningReady:openingReady,sendExact});
        handle=createHybridMultivenueExecutionRuntime({...common,ownerSubmission,executionOpeningReady:openingReady});
      }else handle=createHybridMultivenueReviewRuntime(common);
    }else{
      const pilotReady=process.env.DARDO_HYBRID_PILOT_EXECUTION==="1"?pilotOpeningReady:undefined;
      const ownerSubmission=execution?openOwnerSubmission({path:execution.journalPath,approval:execution.approval,allowedOwners:config.manifest.allowedOwners,deploymentPin:config.manifest.deployment,assertArmed:execution.assertArmed,assertOpeningReady:pilotReady,sendExact}):undefined;
      handle=createHybridRuntime({...common,ownerSubmission,pilotOpeningReady:pilotReady});
    }
  }
  return handle;
}
const paths = new Set(["auth/challenge", "auth/verify", "auth/logout", "auth/resume", "review/prepare", "review/validate", "review/inventory"]);
export async function POST(request: Request, { params }: { params: Promise<{ action: string[] }> }) {
  if (!config || !isPrivateRequest(request, config.rpc.codespace)) return fail(403);
  const action = (await params).action.join("/");
  if (!(paths.has(action) || (config.execution && ["review/prepare-execution","review/submit","review/receipt"].includes(action))) || new URL(request.url).search) return fail(404);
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
