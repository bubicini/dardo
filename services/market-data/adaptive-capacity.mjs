// Nonproduction policy compiler for the existing explicit ProfitLimits ABI.
// All money is integer lamports. Depth is measured, NOT market cap/TVL.
// This is a proposal, not an authorization, oracle or attack-cost proof.
export const SOL=1000000000n;
export const MIN_MARGIN=10000000n;
const BPS=10000n,U64=(1n<<64n)-1n;
const min=(...xs)=>xs.reduce((a,b)=>a<b?a:b);
const max=(a,b)=>a>b?a:b;
const abs=x=>x<0n?-x:x;
const tiers=[{cap:5,age:3600n,vol:500n,util:3000n},{cap:10,age:21600n,vol:300n,util:4000n}];
export const DEVNET_PROFILE=Object.freeze({
 depthHaircutBps:5000n,positionDepthBps:500n,grossDepthBps:2000n,skewDepthBps:1000n,
 reserveDepthBps:500n,utilizationBps:3000n,positionCeiling:250000000n,
 grossCeiling:500000000n,skewCeiling:250000000n,totalReserveCeiling:100000000n,
 positionReserveCeiling:25000000n,maxLeverage:10,maxVolatility:500n
});
const quantity=x=>typeof x==="bigint"&&x>=0n&&x<=U64;
export function compileAdaptivePolicy({depth,capital,age,sourceCap=10}){
 if(![depth,capital,age].every(quantity)||!Number.isInteger(sourceCap)||sourceCap<0||sourceCap>100)throw Error("invalid-risk-input");
 const p=DEVNET_PROFILE, floor=depth*p.depthHaircutBps/BPS;
 const gross=min(floor*p.grossDepthBps/BPS,capital*2n,p.grossCeiling);
 const skew=min(floor*p.skewDepthBps/BPS,gross,p.skewCeiling);
 const notional=min(floor*p.positionDepthBps/BPS,capital,gross,skew,p.positionCeiling);
 const totalReserve=min(floor*p.reserveDepthBps/BPS,capital*p.utilizationBps/BPS,p.totalReserveCeiling);
 const positionReserve=min(totalReserve/2n,p.positionReserveCeiling);
 const cap=Number(min(BigInt(p.maxLeverage),BigInt(sourceCap),age>=21600n?10n:age>=3600n?5n:0n,notional/MIN_MARGIN));
 const reason=cap<1?"minimum-order-does-not-fit":!positionReserve?"no-reserve-capacity":null;
 if(reason)return {reason,policy:null,depthFloor:floor,executionAuthorized:false};
 return {reason:null,depthFloor:floor,executionAuthorized:false,policy:{
   maxPositionReserve:positionReserve,maxTotalReserved:totalReserve,maxPositionNotional:notional,
   maxGrossOi:gross,maxSkew:skew,minDepth:floor,minAge:3600n,maxVolatility:p.maxVolatility,
   maxLeverage:cap,utilization:p.utilizationBps
 }};
}
// Project the existing reserved-open on-chain checks plus the product minimum.
// No price, deposit, or signature is produced here.
export function adaptiveEntry({policy:p,depth,capital,age,volatility,sourceCap,marketCap=10,globalCap=100,
 active,oracleHealthy,longOi=0n,shortOi=0n,reserved=0n,side,margin,leverage,requestedReserve}){
 if(!p||![depth,capital,age,volatility,longOi,shortOi,reserved,margin].every(quantity)||
   !["long","short"].includes(side)||!Number.isInteger(leverage)||leverage<1||
   ![sourceCap,marketCap,globalCap].every(x=>Number.isInteger(x)&&x>=0&&x<=100))throw Error("invalid-entry-input");
 const n=margin*BigInt(leverage),tier=tiers.find(t=>leverage<=t.cap);
 const long=longOi+(side==="long"?n:0n),short=shortOi+(side==="short"?n:0n);
 const room=max(0n,min(p.maxPositionReserve,p.maxTotalReserved-reserved,capital-reserved,
   capital*min(p.utilization,tier?.util??0n)/BPS-reserved));
 const ceiling=side==="short"?min(room,n):room;
 const target=max((n+4n)/5n,margin*10n);
 const reserve=requestedReserve??min(ceiling,target);
 if(!quantity(reserve))throw Error("invalid-reserve");
 const reasons=[];
 if(!active||!oracleHealthy)reasons.push("oracle-or-market-unavailable");
 if(margin<MIN_MARGIN)reasons.push("minimum-margin");
 if(!tier||leverage>Math.min(sourceCap,marketCap,globalCap,p.maxLeverage))reasons.push("leverage-cap");
 if(depth<p.minDepth)reasons.push("depth-below-reviewed-floor");
 if(age<max(p.minAge,tier?.age??0n))reasons.push("age");
 if(volatility>min(p.maxVolatility,tier?.vol??0n))reasons.push("volatility");
 if(n>p.maxPositionNotional)reasons.push("position-notional");
 if(long+short>p.maxGrossOi)reasons.push("gross-oi");
 if(abs(long-short)>p.maxSkew)reasons.push("skew");
 if(!reserve||reserve>ceiling)reasons.push("reserve-capacity");
 return {eligible:reasons.length===0,reasons,notional:n,reserve,executionAuthorized:false};
}
export function capacityAtMinimum(input){
 const {policy}=input;
 if(!policy)return {long:0,short:0};
 const out={long:0,short:0};
 for(const side of ["long","short"])for(let leverage=1;leverage<=policy.maxLeverage;leverage++){
  if(adaptiveEntry({...input,side,leverage,margin:MIN_MARGIN}).eligible)out[side]=leverage;
 }
 return out;
}
