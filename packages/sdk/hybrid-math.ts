// H4.0 exact H3.1 arithmetic; no live source or execution authorization.
import {quote,PRICE_MAX,U64_MAX,type Side} from "./quote.ts";
export const HYBRID_MIN_MARGIN=10_000_000n;
export const HYBRID_TERMS=Object.freeze({cap:0n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:0n});
export type PairTerms={nonce:bigint;makerSide:Side;makerMargin:bigint;makerLeverage:number;takerMargin:bigint;takerLeverage:number;makerCap:bigint;takerCap:bigint;limitPrice:bigint;expiresAtSlot:bigint;atomicCloseConsent:boolean};
export const opposite=(side:Side):Side=>side==="long"?"short":"long";
const min=(a:bigint,b:bigint)=>a<b?a:b;
const gcd=(a:bigint,b:bigint):bigint=>b===0n?a:gcd(b,a%b);
const lcm=(a:bigint,b:bigint)=>a/gcd(a,b)*b;
const u=(v:bigint)=>typeof v==="bigint"&&v>=0n&&v<=U64_MAX;
function check(v:unknown,message:string):asserts v{if(!v)throw new Error(message);}
export function pairEconomics(t:PairTerms,entry=t.limitPrice){
 check(t.atomicCloseConsent===true&&["long","short"].includes(t.makerSide)&&
  u(t.nonce)&&u(t.expiresAtSlot)&&t.limitPrice>0n&&t.limitPrice<=PRICE_MAX&&
  u(t.makerMargin)&&u(t.takerMargin)&&t.makerMargin>=HYBRID_MIN_MARGIN&&t.takerMargin>=HYBRID_MIN_MARGIN&&
  u(t.makerCap)&&u(t.takerCap)&&t.makerCap>0n&&t.takerCap>0n&&
  t.makerCap<=t.takerMargin&&t.takerCap<=t.makerMargin&&
  Number.isInteger(t.makerLeverage)&&Number.isInteger(t.takerLeverage),"InvalidPair");
 const a=quote({margin:t.makerMargin,leverage:BigInt(t.makerLeverage),entry,mark:entry,side:t.makerSide,terms:HYBRID_TERMS,permissionless:false,profitReserve:t.makerCap});
 const b=quote({margin:t.takerMargin,leverage:BigInt(t.takerLeverage),entry,mark:entry,side:opposite(t.makerSide),terms:HYBRID_TERMS,permissionless:false,profitReserve:t.takerCap});
 check(a.notional===b.notional&&a.openFee===b.openFee,"InvalidPair");
 return {notional:a.notional,fee:a.openFee};
}
export function splitPair(t:PairTerms,fill:bigint,entry=t.limitPrice){
 const {notional,fee}=pairEconomics(t,entry);
 check(u(fill)&&fill>0n&&fill<=notional,"InvalidPair");
 if(fill===notional)return {filled:{...t},remaining:null,fee,remainingFee:0n};
 const exact=(x:bigint)=>{check(x*fill%notional===0n,"InexactPair");return x*fill/notional;};
 const filled={...t,makerMargin:exact(t.makerMargin),takerMargin:exact(t.takerMargin),makerCap:exact(t.makerCap),takerCap:exact(t.takerCap)};
 const remaining={...t,makerMargin:t.makerMargin-filled.makerMargin,takerMargin:t.takerMargin-filled.takerMargin,makerCap:t.makerCap-filled.makerCap,takerCap:t.takerCap-filled.takerCap};
 const a=pairEconomics(filled,entry),b=pairEconomics(remaining,entry);
 check(a.notional===fill&&b.notional===notional-fill&&a.fee+b.fee===fee,"InexactFee");
 return {filled,remaining,fee:a.fee,remainingFee:b.fee};
}
// Conservative maximum valid partial lot. A 5000-lamport nominal multiple
// makes 6bps fee integral; full fill is always considered first. There can
// be valid smaller non-integral-fee lots, intentionally not searched.
export function largestPairFill(t:PairTerms,maxNotional:bigint){
 const {notional:n}=pairEconomics(t);
 check(u(maxNotional),"InvalidAmount");
 if(maxNotional>=n)return n;
 let quantum=5000n;
 for(const v of [t.makerMargin,t.takerMargin,t.makerCap,t.takerCap])quantum=lcm(quantum,n/gcd(n,v));
 const minimum=HYBRID_MIN_MARGIN*BigInt(Math.max(t.makerLeverage,t.takerLeverage));
 const upper=min(maxNotional,n-minimum);
 if(upper<minimum)return 0n;
 const fill=upper/quantum*quantum;
 if(fill<minimum)return 0n;
 try{splitPair(t,fill);return fill;}catch{return 0n;}
}
export function pairSettlement(t:PairTerms,entry:bigint,mark:bigint){
 const {notional,fee}=pairEconomics(t,entry);
 check(mark>0n&&mark<=PRICE_MAX,"InvalidPrice");
 const makerWins=t.makerSide==="long"?mark>=entry:mark<=entry;
 const delta=mark>=entry?mark-entry:entry-mark,limit=makerWins?t.makerCap:t.takerCap;
 const amount=min(notional*delta/entry,limit),makerPnl=makerWins?amount:-amount;
 const mg=t.makerMargin+makerPnl,tg=t.takerMargin-makerPnl,makerFee=min(fee,mg),takerFee=min(fee,tg);
 const makerKo=(makerPnl<0n?-makerPnl:0n)+makerFee>=t.makerMargin*8500n/10000n;
 const takerKo=(makerPnl>0n?makerPnl:0n)+takerFee>=t.takerMargin*8500n/10000n;
 return {makerPnl,takerPnl:-makerPnl,makerFee,takerFee,makerPayout:mg-makerFee,takerPayout:tg-takerFee,trigger:amount===limit||makerKo||takerKo};
}
