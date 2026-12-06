// Single-process, request-scoped RPC context. Optional separately armed owner submission.
import {AsyncLocalStorage} from "node:async_hooks";
import {createHybridPrivateHost} from "./private-host.mjs";
import {createHybridReviewGateway,createHybridReleaseReviewGateway,createHybridSingleSourceReviewGateway,createHybridMultivenueReviewGateway,createHybridMultivenueExecutionGateway} from "./review-gateway.mjs";
import {isHybridReleaseManifest,isHybridSingleSourceManifest,isHybridMultivenueManifest} from "./manifest.mjs";
import {candidateCoder,candidateReleaseCoder,candidateSingleSourceCoder,candidateMultivenueCoder,hybridRentSizes,discoverHybridCandidates,readHybridSnapshot} from "./snapshot.mjs";
const methods=["getGenesisHash","getMultipleAccountsInfoAndContext","getProgramAccounts","getMinimumBalanceForRentExemption","getLatestBlockhashAndContext","getFeeForMessage","getBlockHeight","simulateTransaction"];
export function createHybridRuntime(options){return runtime(options,false);}
export function createHybridReleaseReviewRuntime(options){
 if(!options||!isHybridReleaseManifest(options.manifest)||isHybridSingleSourceManifest(options.manifest)||isHybridMultivenueManifest(options.manifest)||options.ownerSubmission!==undefined||options.pilotOpeningReady!==undefined)throw Error("Release review only");
 return runtime(options,true);
}
export function createHybridSingleSourceReviewRuntime(options){
 if(!options||!isHybridSingleSourceManifest(options.manifest)||options.ownerSubmission!==undefined||options.pilotOpeningReady!==undefined)throw Error("Single-source review only");
 return runtime(options,3);
}
export function createHybridMultivenueReviewRuntime(options){
 if(!options||!isHybridMultivenueManifest(options.manifest)||options.ownerSubmission!==undefined||options.pilotOpeningReady!==undefined||options.executionOpeningReady!==undefined)throw Error("Multivenue review only");
 return runtime(options,4);
}
export function createHybridMultivenueExecutionRuntime(options){
 if(!options||!isHybridMultivenueManifest(options.manifest)||!options.ownerSubmission||typeof options.executionOpeningReady!=="function"||options.pilotOpeningReady!==undefined)throw Error("Explicit multivenue execution runtime required");
 return runtime(options,4);
}
function runtime({manifest,origin,idlBytes,connectionFor,ownerSubmission,pilotOpeningReady,executionOpeningReady,now=Date.now},release){
 if(!release&&isHybridReleaseManifest(manifest))throw Error("Release manifest requires release runtime");
 if(typeof connectionFor!=="function")throw Error("Private transport required");
 if(ownerSubmission&&!["assertReady","submitReviewed","pending","receipt"].every(k=>typeof ownerSubmission[k]==="function"))throw Error("Invalid private submission dependency");
 const coder=(release===4?candidateMultivenueCoder:release===3?candidateSingleSourceCoder:release?candidateReleaseCoder:candidateCoder)(idlBytes),scope=new AsyncLocalStorage();
 const connection=Object.freeze(Object.fromEntries((ownerSubmission?[...methods,"getSignatureStatuses"]:methods).map(name=>[name,(...args)=>{
  const s=scope.getStore();if(!s)throw Error("RPC outside request");s.signal.throwIfAborted();
  return s.connection[name](...args);
 }])));
 const registry=new Map(manifest.markets.map(m=>[m.mint.toBase58(),m]));
 let rentCache=null;
 const gateway=(release===4?(ownerSubmission?createHybridMultivenueExecutionGateway:createHybridMultivenueReviewGateway):release===3?createHybridSingleSourceReviewGateway:release?createHybridReleaseReviewGateway:createHybridReviewGateway)({connection,deploymentPin:manifest.deployment,now,pilotOpeningReady,executionOpeningReady,...(ownerSubmission?{submitReviewed:e=>{scope.getStore().signal.throwIfAborted();return ownerSubmission.submitReviewed({...e,signal:scope.getStore().signal});}}:{}),readSnapshot:async({mint,owner,minContextSlot})=>{
  const market=registry.get(mint.toBase58());if(!market)throw Error("Unreviewed market");
  const s=scope.getStore();if(!s)throw Error("RPC outside request");
  if(release===4&&rentCache&&now()-rentCache.at<60000)s.rents??=Promise.resolve(rentCache.rents);
  s.rents??=Promise.all(hybridRentSizes.map(async size=>{
   const rent=await connection.getMinimumBalanceForRentExemption(size,"confirmed");
   if(!Number.isSafeInteger(rent)||rent<=0)throw Error("Rent unavailable");return [size,BigInt(rent)];
  })).then(entries=>new Map(entries));
  const rents=await s.rents;
  if(release===4&&(!rentCache||now()-rentCache.at>=60000))rentCache={at:now(),rents};
  const discovered=await discoverHybridCandidates({connection,coder,registry:market,minContextSlot});
  return readHybridSnapshot({connection,coder,rents,registry:market,owner,...discovered,minContextSlot:Math.max(minContextSlot??0,discovered.minContextSlot)});
 }});
 const host=createHybridPrivateHost({origin,allowedOwners:manifest.allowedOwners,now,allowExecution:Boolean(ownerSubmission),...(release===4&&ownerSubmission?{sessionTtl:3600000}:{}),gateway:ownerSubmission?{...gateway,prepareExecution:b=>{ownerSubmission.assertReady(b.owner);return gateway.prepareExecution(b);},...(release===4&&typeof ownerSubmission.hasReceipt==="function"?{hasReceipt:(owner,id)=>ownerSubmission.hasReceipt(owner,id),submit:async(b,owner)=>{try{return await gateway.submit(b);}catch(e){if(!ownerSubmission.hasReceipt(owner,b.id)){const error=Error("Transaction rejected before send");error.code="PRE_SEND_REJECTED";console.warn("DARDO_V4_PRE_SEND_REJECTED",JSON.stringify({reviewId:b.id,reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(e?.message??"")?e.message:"validation-unavailable"}));throw error;}throw e;}}}:{}),receipt:async(owner,id)=>{const pending=id===null?ownerSubmission.pending(owner):null;return id===null&&!pending?null:ownerSubmission.receipt(owner,id??pending.reviewId,connection);}}:gateway});
 return async request=>{
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(18_000)]);
  return scope.run({signal,connection:connectionFor(signal)},()=>host(request));
 };
}
