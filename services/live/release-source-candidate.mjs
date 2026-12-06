// Reusable release source candidates. Do not route these outputs into a
// signing relay: deployment, venue semantics and economic policy are separate.
import {PublicKey} from "@solana/web3.js";
import {PRICE_MAX} from "../../packages/sdk/quote.ts";
import {AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool,decodeExecutionSnapshot,decodeObservationSnapshot} from "./pumpswap.mjs";
import {DLMM,readSolDlmmPair,observeSolDlmm} from "./meteora-observation.mjs";
import {pumpReserveEnvelope,dlmmDepthEnvelope} from "./release-source-math.mjs";
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const key=x=>{check(typeof x==="string","candidate-address");const k=new PublicKey(x);check(String(k)===x,"candidate-address");return k;};
const raw=a=>a&&a.data?.[1]==="base64"?{...a,owner:key(a.owner),data:Buffer.from(a.data[0],"base64")}:null;
function batch(keys,snapshot,expectedKeys){
 check(Array.isArray(keys)&&Array.isArray(snapshot?.value)&&keys.length===expectedKeys.length&&snapshot.value.length===keys.length&&
  keys.every((k,i)=>k===String(expectedKeys[i]))&&Number.isSafeInteger(snapshot.context?.slot)&&snapshot.context.slot>0,"candidate-snapshot-identity");
 return snapshot.value.map(raw);
}
export function decodeReleasePumpCandidate({mint,pool,keys,snapshot}){
 const base=key(mint),baseProgram=key(snapshot?.value?.[1]?.owner);
 check(baseProgram.equals(TOKEN)||baseProgram.equals(TOKEN_2022),"candidate-mint-program");
 const expected=canonicalPool(base,baseProgram);
 check(String(expected.pool)===pool,"candidate-pool-identity");
 const values=batch(keys,snapshot,[expected.pool,base,WSOL,expected.baseVault,expected.quoteVault,expected.global]);
 const observed=decodeObservationSnapshot(expected,values);
 const d=Buffer.alloc(287);values[0].data.copy(d,0,0,287);
 const virtualQuote=(d.readBigInt64LE(253)<<64n)|d.readBigUInt64LE(245);
 const accrued=d.readBigUInt64LE(271)+d.readBigUInt64LE(279);
 const envelope=pumpReserveEnvelope({base:observed.base,quote:observed.sol,virtualQuote,accrued,decimals:observed.decimals});
 check(envelope.markUpper<=PRICE_MAX&&envelope.markUpper===observed.mark,"candidate-pump-mark");
 let strict=false;try{decodeExecutionSnapshot(expected,values);strict=true;}catch(e){if(e.message!=="unsupported-pool-mode")throw e;}
 check(strict||observed.poolMode==="boosted-observation","candidate-pump-mode");
 return {venue:"pumpswap",program:String(AMM),mint,pool,sourceSlot:snapshot.context.slot,mode:observed.poolMode,
  strictSourceCompatible:strict,...envelope,revisionVerified:false,sourceIntegrityProven:false,economicPolicyApproved:false};
}
export function decodeReleaseDlmmCandidate({mint,pool,keys,snapshot}){
 const base=key(mint),poolKey=key(pool);
 check(keys?.[0]===pool&&snapshot?.value?.length===6,"candidate-snapshot-identity");
 const p=readSolDlmmPair(raw(snapshot.value[0]),{pool:poolKey,mint:base});
 const values=batch(keys,snapshot,[poolKey,p.binArray,p.x,p.y,p.reserveX,p.reserveY]);
 // Candidate scope uses classic immutable SPL supply/authority and no
 // Token-2022 fee or hook extensions. Existing observation stays unchanged.
 const mintInfo=values[p.baseIsX?2:3];
 check(mintInfo?.data?.length===82&&mintInfo.data.readUInt32LE(0)===0&&mintInfo.data.readUInt32LE(46)===0,"candidate-dlmm-mint-authority");
 const observed=observeSolDlmm(p,values);
 check(observed.mark<=PRICE_MAX,"candidate-dlmm-mark");
 const envelope=dlmmDepthEnvelope({...observed.localOnePercent,physicalQuote:observed.physicalQuote});
 return {venue:"meteora-dlmm",program:String(DLMM),mint,pool,sourceSlot:snapshot.context.slot,mode:"active-array-mm",
  markLower:observed.mark,markUpper:observed.mark,activeId:observed.activeId,binStep:observed.binStep,
  ...envelope,revisionVerified:false,sourceIntegrityProven:false,economicPolicyApproved:false};
}
