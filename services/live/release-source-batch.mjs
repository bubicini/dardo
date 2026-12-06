// R3J: reusable read-only source adapter. No sourceValid or signing capability.
import {PublicKey} from "@solana/web3.js";
import {PRICE_MAX} from "../../packages/sdk/quote.ts";
import {canonicalPool,decodeObservationSnapshot,WSOL,TOKEN,TOKEN_2022,AMM} from "./pumpswap.mjs";
import {DLMM,STONK,STONK_POOL,readStonkPair} from "./meteora-observation.mjs";
import {decodeReleaseDlmmCandidate} from "./release-source-candidate.mjs";
import {documentedPumpReserves} from "./pump-documented-reserves.mjs";
import {readDlmmFeeReference} from "./dlmm-fee-reference.mjs";
export const DLMM_REVISION=Object.freeze({program:String(DLMM),programData:"HZcJwcJ2njPDxZtpPoKnF8v2w9QAx2rS7TdJPSRkbEhu",slot:423977638,authority:"JADaUV8kvDpDbJr55wxXJHVaBS3VCj8thZZHjfeuCVLd",idl:null,payloadSha:"d296c6771cec945601027613ca637c1be6721044c5859009d41c453477844c1f"});
export const PUMP_TARGETS=Object.freeze([
 Object.freeze({symbol:"CLAUDIA",mint:"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",pool:"Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr"}),
 Object.freeze({symbol:"mihao",mint:"4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",pool:"Ho1aSG6WGH1FfXdEHrK2f4Ggt1Hoxo9s5jcLMDqeyeBz"}),
 Object.freeze({symbol:"NIO",mint:"7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",pool:"B4Wmjc6PvjCtU3qSVS3eTT9Mr4M5V5jBkRQctWANTc71"})
]);
const req=(ok,m)=>{if(!ok)throw Error(m);};
const raw=a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null;
export function assertDlmmRevision(r){req(r&&Object.keys(DLMM_REVISION).every(k=>r[k]===DLMM_REVISION[k]),"dlmm-revision-changed");}
export function assertSourceClock(slot,floor,time,now){
 req(Number.isSafeInteger(slot)&&slot>=floor&&Number.isSafeInteger(time)&&time>0&&Number.isSafeInteger(now)&&time<=now&&now-time<=15,"candidate-source-stale");
}
const identity=(rows)=>JSON.stringify(rows);
export async function readReleaseSourceBatch({rpc,pumpGuard,dlmmCapture,mints,now=()=>Math.floor(Date.now()/1000)}){
 const selected=mints??[String(STONK),...PUMP_TARGETS.map(t=>t.mint)];
 req(Array.isArray(selected)&&selected.length>=1&&selected.length<=4&&new Set(selected).size===selected.length&&selected.every(m=>m===String(STONK)||PUMP_TARGETS.some(t=>t.mint===m)),"candidate-scope");
 const wantDlmm=selected.includes(String(STONK)),wantPump=PUMP_TARGETS.filter(t=>selected.includes(t.mint));
 const [beforePump,beforeDlmm]=await Promise.all([wantPump.length?pumpGuard.check():null,wantDlmm?dlmmCapture.fingerprint():null]);
 if(wantDlmm){req(beforeDlmm.revisions.length===1,"dlmm-revision-count");assertDlmmRevision(beforeDlmm.revisions[0]);}
 const floor=Math.max(beforePump?.context??0,beforeDlmm?.context??0);
 let p,dlmmKeys=[],snapshotFloor=floor;
 if(wantDlmm){const first=await rpc("getAccountInfo",[String(STONK_POOL),{commitment:"finalized",encoding:"base64",minContextSlot:floor}],3);
 req(Number.isSafeInteger(first.context?.slot)&&first.context.slot>=floor,"candidate-pair-context");snapshotFloor=first.context.slot;
 p=readStonkPair(raw(first.value));dlmmKeys=[STONK_POOL,p.binArray,p.x,p.y,p.reserveX,p.reserveY].map(String);}
 const pump=wantPump.map(target=>{const m=new PublicKey(target.mint),c=canonicalPool(m,TOKEN),e=canonicalPool(m,TOKEN_2022);
  req(String(c.pool)===target.pool&&String(e.pool)===target.pool,"candidate-pump-identity");return {target,c,e};});
 const keys=[...new Set([...dlmmKeys,...pump.flatMap(({c,e})=>[c.pool,c.base,WSOL,c.baseVault,e.baseVault,c.quoteVault,c.global].map(String))])];
 req(keys.length<=100,"candidate-batch-bound");
 const snap=await rpc("getMultipleAccounts",[keys,{commitment:"finalized",encoding:"base64",minContextSlot:snapshotFloor}],3);
 const slot=snap.context?.slot;
 req(Number.isSafeInteger(slot)&&slot>=snapshotFloor&&snap.value?.length===keys.length,"candidate-batch-context");
 // Independent reads after the same finalized snapshot can overlap. The
 // after-revision bracket still must cover this exact slot and match before.
 const [time,afterPump,afterDlmm]=await Promise.all([
  rpc("getBlockTime",[slot],3),
  wantPump.length?pumpGuard.check():null,
  wantDlmm?dlmmCapture.fingerprint():null
 ]);
 const accounts=new Map(keys.map((k,i)=>[k,snap.value[i]])),get=k=>raw(accounts.get(String(k)));
 const rows=[];
 // A bin transition between reads invalidates this tick rather than mixing arrays.
 if(wantDlmm){const current=readStonkPair(get(STONK_POOL));req(current.activeId===p.activeId&&current.binArray.equals(p.binArray),"candidate-dlmm-bin-advanced");
 const d=decodeReleaseDlmmCandidate({mint:String(STONK),pool:String(STONK_POOL),keys:dlmmKeys,snapshot:{context:{slot},value:dlmmKeys.map(k=>accounts.get(k))}});
 rows.push({symbol:"STONK",mint:String(STONK),pool:String(STONK_POOL),program:String(DLMM),sourceSlot:slot,timestamp:time,mark:d.markLower,candidateDepth:d.candidateDepth,feeReference:readDlmmFeeReference(get(STONK_POOL).data),sourceRevision:DLMM_REVISION,sourceIntegrityProven:false,economicPolicyApproved:false,executionAuthorized:false});
 }
 for(const {target,c,e} of pump){
  try{
  const mint=get(c.base);req(mint?.owner.equals(TOKEN)||mint?.owner.equals(TOKEN_2022),"candidate-mint-program");
  const expected=mint.owner.equals(TOKEN_2022)?e:c;
  const values=[expected.pool,expected.base,WSOL,expected.baseVault,expected.quoteVault,expected.global].map(get),o=decodeObservationSnapshot(expected,values);
  const bytes=Buffer.alloc(287);values[0].data.copy(bytes,0,0,287);
  const m=documentedPumpReserves({base:o.base,quote:o.sol,virtualQuote:(bytes.readBigInt64LE(253)<<64n)|bytes.readBigUInt64LE(245),protocolFees:bytes.readBigUInt64LE(271),creatorFees:bytes.readBigUInt64LE(279),decimals:o.decimals});
  req(m.mark===o.mark&&m.mark<=PRICE_MAX&&m.candidateDepth===o.depth,"candidate-pump-math");
  const revision=beforePump.revisions.find(x=>x.program===String(AMM));req(revision&&revision.slot<=slot,"candidate-pump-revision");
  rows.push({...target,program:String(AMM),sourceSlot:slot,timestamp:time,...m,sourceRevision:revision,sourceIntegrityProven:false,economicPolicyApproved:false,executionAuthorized:false});
  }catch(e){if(!mints)throw e;/* Selected runtime scope: one invalid market must not halt the others. */}
 }
 if(wantPump.length)req(afterPump.context>=slot&&identity(beforePump.revisions)===identity(afterPump.revisions),"candidate-pump-revision-bracket");
 if(wantDlmm){req(afterDlmm.context>=slot&&afterDlmm.revisions.length===1,"candidate-dlmm-revision-bracket");assertDlmmRevision(afterDlmm.revisions[0]);}
 assertSourceClock(slot,snapshotFloor,time,now());
 return {rows,slot,time,sourceRevisionMatched:true,executionAuthorized:false};
}
