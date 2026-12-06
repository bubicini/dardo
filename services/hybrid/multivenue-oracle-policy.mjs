// Private Devnet-only risk authorization; never infer approval from an observed source.
import {createHash} from "node:crypto";
import {oracleMarketScope} from "./v4-single-market-scope.mjs";
import {v4CumulativeCap} from "../market-data/v4-pilot-budget.mjs";
import {DLMM_REVISION,PUMP_TARGETS} from "../live/release-source-batch.mjs";
import {STONK,STONK_POOL,DLMM} from "../live/meteora-observation.mjs";
import {AMM} from "../live/pumpswap.mjs";
const req=(x,m)=>{if(!x)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const uint=(x,max)=>typeof x==="string"&&/^[1-9][0-9]{0,19}$/.test(x)&&BigInt(x)<=max;
const safe=x=>Number.isSafeInteger(x)&&x>0;
export const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
export const candidateScope=Object.freeze([{mint:String(STONK),pool:String(STONK_POOL),program:String(DLMM),payloadSha:DLMM_REVISION.payloadSha},...PUMP_TARGETS.map(m=>({...m,program:String(AMM),payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"}))].map(Object.freeze));
const exact=(x,keys)=>x&&Object.keys(x).sort().join(",")===keys.split(",").sort().join(",");
export function parseMultivenueOracleApproval(raw,manifest,manifestSha,ownerApprovalId,now=Date.now()){
 req(exact(raw,"mode,manifestSha,ownerApprovalId,expiresAt,maxWrites,budgetLamports,acknowledgesUnverifiedEconomics,markets"+(raw&&Object.hasOwn(raw,"pilotMint")?",pilotMint,pilotCreditBaseline":"")+(raw&&Object.hasOwn(raw,"pilotCumulativeCap")?",pilotCumulativeCap":""))&&raw.mode==="devnet-test-sol-only"&&raw.acknowledgesUnverifiedEconomics===true&&hex(manifestSha)&&hex(ownerApprovalId)&&raw.manifestSha===manifestSha&&raw.ownerApprovalId===ownerApprovalId,"Explicit Devnet source policy required");
 req(safe(raw.expiresAt)&&raw.expiresAt>now&&raw.expiresAt<=now+3600000&&safe(raw.maxWrites)&&raw.maxWrites<=v4CumulativeCap(raw)&&safe(raw.budgetLamports)&&raw.budgetLamports>=raw.maxWrites*10000&&raw.budgetLamports<=v4CumulativeCap(raw)*10000,"Bounded oracle approval required");
 req(Array.isArray(raw.markets)&&raw.markets.length>0&&raw.markets.length<=4&&raw.markets.length===manifest.markets.length,"Explicit source scope required");
 const rows=raw.markets.map(m=>{
  req(exact(m,"mint,pool,program,payloadSha,maxDepthLamports,evidenceHash")&&hex(m.evidenceHash)&&uint(m.maxDepthLamports,100000000000n),"Invalid source authorization");
  const known=candidateScope.find(x=>x.mint===m.mint),market=manifest.markets.find(x=>String(x.mint)===m.mint);
  req(known&&market?.mode==="live"&&market.singleSource===true&&String(market.primary.pool)===m.pool&&String(market.primary.program)===m.program&&["pool","program","payloadSha"].every(k=>known[k]===m[k]),"Source scope mismatch");
  return Object.freeze({...m});
 });
 req(new Set(rows.map(x=>x.mint)).size===rows.length,"Duplicate oracle authorization");
 oracleMarketScope(manifest,raw);
 if(Object.hasOwn(raw,"pilotMint"))req(Number.isSafeInteger(raw.pilotCreditBaseline)&&raw.pilotCreditBaseline>=0&&raw.pilotCreditBaseline<=10000000,"Invalid finite pilot credit baseline");
 return Object.freeze({...raw,markets:Object.freeze(rows)});
}
export function approvedObservation(row,state,approved,nowSeconds){
 req(row&&approved&&row.mint===approved.mint&&row.pool===approved.pool&&row.program===approved.program&&row.sourceRevision?.program===approved.program&&row.sourceRevision?.payloadSha===approved.payloadSha&&row.executionAuthorized===false&&row.sourceIntegrityProven===false&&row.economicPolicyApproved===false,"Unreviewed source identity");
 req(safe(row.sourceSlot)&&safe(row.timestamp)&&safe(nowSeconds)&&row.timestamp<=nowSeconds&&nowSeconds-row.timestamp<=15&&typeof row.mark==="bigint"&&row.mark>0n&&typeof row.candidateDepth==="bigint"&&row.candidateDepth>0n,"Stale or invalid observation");
 const time=BigInt(row.timestamp),slot=BigInt(row.sourceSlot),prior=BigInt(state.feed.latest.timestamp.toString()),seq=BigInt(state.feed.latest.sequence.toString());
 if(time<state.createdAt||time>state.now||state.now-time>15n||slot<=BigInt(state.feed.sourceSlot.toString())||seq>0n&&time-prior<5n)return null;
 const mark=BigInt(state.feed.latest.markLo.toString())|(BigInt(state.feed.latest.markHi.toString())<<64n),delta=mark>row.mark?mark-row.mark:row.mark-mark;
 const vol=mark===0n?0n:(delta*10000n+mark-1n)/mark,depth=BigInt(approved.maxDepthLamports);
 return {pool:state.pool,sourceProgram:state.program,network:{mainnet:{}},version:1,sourceSlot:slot,timestamp:time,sequence:seq+1n,mark:row.mark,depth:row.candidateDepth<depth?row.candidateDepth:depth,volatilityBps:Number(vol>65535n?65535n:vol),sourceValid:true};
}
