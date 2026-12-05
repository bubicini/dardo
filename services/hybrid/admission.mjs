// Conservative projection over a verified snapshot. No broadcast.
import {planHybridRoute,hybridPairAddress,finishHybridPosition,finishHybridPair,cancelHybridOrder} from "../../packages/sdk/hybrid.ts";
import {HYBRID_TERMS,pairSettlement,splitPair} from "../../packages/sdk/hybrid-math.ts";
import {quote,U64_MAX,quoteSequenceAllowed} from "../../packages/sdk/quote.ts";
const req=(x,m)=>{if(!x)throw Error(m)},abs=x=>x<0n?-x:x;
const tiers=[[5,3600n,500n,3000],[10,21600n,300n,4000],[25,86400n,150n,5000],[50,604800n,75n,5500],[100,2592000n,25n,6000]];
const independent=(snapshot,actor)=>!snapshot.publishers.some(p=>p.equals(actor));
function tier(s,lev){
 const t=tiers.find(t=>lev<=t[0]);
 req(t&&lev>=1&&lev<=Math.min(s.sourceCap,s.globalCap,s.bookCap,s.limits.maxLeverage)&&s.oracle.age>=t[1]&&s.oracle.volatility<=t[2],"RiskLimit: leverage tier");
 return t;
}
export function reviewHybridOpening(s,request,{networkFeeBudget}){
 const l=s.limits;
 req(s.owner&&s.active&&s.oracle.status==="Active"&&independent(s,s.owner)&&s.oracle.depth>=l.minDepth&&s.oracle.age>=l.minAge&&s.oracle.volatility<=BigInt(l.maxVolatilityBps),"RiskLimit: oracle or market");
 req(typeof networkFeeBudget==="bigint"&&networkFeeBudget>0n,"Missing network fee budget");
 const nonce=s.traderNonce??0n;
 req(request.intent.nonce===nonce&&quoteSequenceAllowed(request.intent.sequence,s.oracle.sequence)&&request.intent.expiresAtSlot>=s.slot&&request.intent.expiresAtSlot-s.slot<=128n,"Stale intent");
 tier(s,request.leverage);
 const plan=planHybridRoute({...request,market:s.market,mode:s.mode,owner:s.owner,mark:s.oracle.mark,slot:s.slot,orders:s.orders.filter(o=>independent(s,o.maker)),initializeTrader:s.traderNonce===null});
 let long=s.longOi,short=s.shortOi,reserved=s.reserved,bucketReserved=s.bucketReserved,next=nonce,locked=s.locked;
 let rent=s.traderNonce===null?s.rents.get(81):0n;
 req(typeof rent==="bigint","Missing trader rent");
 for(const f of plan.fills){
  const t=tier(s,request.leverage);
  req(f.notional<=l.maxPositionNotional&&f.profitCap<=l.maxPositionReserve,"RiskLimit: position");
  if(f.kind==="pair"){
   const order=s.orders.find(o=>hybridPairAddress(o.address,s.owner,next).equals(f.address));
   req(order,"Missing matched order");const q=splitPair(order.terms,f.notional,s.oracle.mark).filled;
   tier(s,q.makerLeverage);req(q.makerCap<=l.maxPositionReserve,"RiskLimit: maker cap");
   long+=f.notional;short+=f.notional;locked+=q.makerMargin+q.takerMargin;
  }else{
   if(request.side==="long")long+=f.notional;else short+=f.notional;
   reserved+=f.profitCap;bucketReserved+=f.profitCap;locked+=f.margin;
   // No credit for fees from this route.
   req(reserved+s.floor<=s.capital&&bucketReserved<=l.maxTotalReserved&&reserved*10000n<=s.capital*BigInt(Math.min(t[3],l.utilizationBps)),"RiskLimit: shared reserve");
  }
  req(long+short<=l.maxGrossOi&&abs(long-short)<=l.maxSkew&&locked<=U64_MAX,"RiskLimit: exposure");
  const r=s.rents.get(f.kind==="pair"?245:170);req(typeof r==="bigint"&&r>0n,"Missing position rent");rent+=r;next++;
 }
 req(s.walletSol>=plan.walletDebit+rent+networkFeeBudget,"Insufficient wallet balance");
 return {...plan,rent,networkFeeBudget,maxWalletDebit:plan.walletDebit+rent+networkFeeBudget,projected:{long,short,reserved,bucketReserved,locked},snapshotSlot:s.slot,context:s.context,executionAuthorized:false};
}
// Bounded instructions only, no signer or live worker. Caller must re-read,
// simulate, verify deployment hash and enforce fees/budgets before submission.
export function keeperCandidates(s,actor){
 const tasks=[];
 for(const o of s.orders)if(s.slot>=o.terms.expiresAtSlot)tasks.push({kind:"expire",address:o.address,instruction:cancelHybridOrder(o,actor)});
 if(!["Active","Reduce only"].includes(s.oracle.status)||!independent(s,actor))return tasks.slice(0,8);
 for(const p of s.positions){
  if(!independent(s,p.owner))continue;
  const q=quote({...p,leverage:BigInt(p.leverage),mark:s.oracle.mark,terms:HYBRID_TERMS,permissionless:false,profitReserve:p.reserve});
  if(q.reason!=="VOLUNTARY")tasks.push({kind:"position",address:p.address,reason:q.reason,instruction:finishHybridPosition(s.market,s.mode,p.owner,p.nonce,actor)});
 }
 for(const p of s.pairs){
  if(!independent(s,p.maker)||!independent(s,p.taker))continue;
  const q=pairSettlement(p.terms,p.entry,s.oracle.mark);
  if(q.trigger)tasks.push({kind:"pair",address:p.address,instruction:finishHybridPair(s.market,s.mode,p.order,p.maker,p.taker,p.nonce,actor)});
 }
 return tasks.slice(0,8);
}
