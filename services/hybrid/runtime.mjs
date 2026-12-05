// Single-process, request-scoped RPC context. No send method.
import {AsyncLocalStorage} from "node:async_hooks";
import {createHybridPrivateHost} from "./private-host.mjs";
import {createHybridReviewGateway} from "./review-gateway.mjs";
import {candidateCoder,hybridRentSizes,discoverHybridCandidates,readHybridSnapshot} from "./snapshot.mjs";
const methods=["getGenesisHash","getMultipleAccountsInfoAndContext","getProgramAccounts","getMinimumBalanceForRentExemption","getLatestBlockhashAndContext","getFeeForMessage","getBlockHeight","simulateTransaction"];
export function createHybridRuntime({manifest,origin,idlBytes,connectionFor}){
 if(typeof connectionFor!=="function")throw Error("Private transport required");
 const coder=candidateCoder(idlBytes),scope=new AsyncLocalStorage();
 const connection=Object.freeze(Object.fromEntries(methods.map(name=>[name,(...args)=>{
  const s=scope.getStore();if(!s)throw Error("RPC outside request");s.signal.throwIfAborted();
  return s.connection[name](...args);
 }])));
 const registry=new Map(manifest.markets.map(m=>[m.mint.toBase58(),m]));
 const gateway=createHybridReviewGateway({connection,deploymentPin:manifest.deployment,readSnapshot:async({mint,owner,minContextSlot})=>{
  const market=registry.get(mint.toBase58());if(!market)throw Error("Unreviewed market");
  const s=scope.getStore();if(!s)throw Error("RPC outside request");
  s.rents??=Promise.all(hybridRentSizes.map(async size=>{
   const rent=await connection.getMinimumBalanceForRentExemption(size,"confirmed");
   if(!Number.isSafeInteger(rent)||rent<=0)throw Error("Rent unavailable");return [size,BigInt(rent)];
  })).then(entries=>new Map(entries));
  const rents=await s.rents;
  const discovered=await discoverHybridCandidates({connection,coder,registry:market,minContextSlot});
  return readHybridSnapshot({connection,coder,rents,registry:market,owner,...discovered,minContextSlot:Math.max(minContextSlot??0,discovered.minContextSlot)});
 }});
 const host=createHybridPrivateHost({origin,allowedOwners:manifest.allowedOwners,gateway});
 return async request=>{
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(18_000)]);
  return scope.run({signal,connection:connectionFor(signal)},()=>host(request));
 };
}
