// High-leverage target planning for the existing explicit reserve / dual-feed ABI.
// Never imported by signing paths. Monetary values are integer lamports.
import {riskEnvelope} from "./risk-envelope.mjs";
import {quote,U64_MAX} from "../../packages/sdk/quote.ts";
import {pilotReserveTarget} from "../../apps/web/app/r07/live/pilot-reserve.ts";
const BPS=10000n, SOL=1000000000n, MIN_MARGIN=10000000n, MAX_NOTIONAL=1000000000000000n;
const min=(...xs)=>xs.reduce((a,b)=>a<b?a:b),max=(a,b)=>a>b?a:b;
const ceil=(a,b)=>(a+b-1n)/b;
const uint=x=>typeof x==="bigint"&&x>=0n&&x<=U64_MAX;
const tiers=[{cap:5,age:3600n,vol:500n,util:3000n},{cap:10,age:21600n,vol:300n,util:4000n},{cap:25,age:86400n,vol:150n,util:5000n},{cap:50,age:604800n,vol:75n,util:5500n},{cap:100,age:2592000n,vol:25n,util:6000n}];
const terms=Object.freeze({cap:0n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:10000000n});
export function orderTarget({margin,leverage,side="long",utilization=4000n,profitReserve}){
 if(!uint(margin)||margin<MIN_MARGIN||!Number.isInteger(leverage)||leverage<1||leverage>100||!["long","short"].includes(side)||
    !uint(utilization)||utilization<1n||utilization>6000n)throw Error("invalid-target");
 const notional=margin*BigInt(leverage),tier=tiers.find(t=>leverage<=t.cap);
 if(notional>MAX_NOTIONAL)throw Error("notional-protocol-limit");
 const target=pilotReserveTarget(notional,margin);
 const reserve=profitReserve??(side==="short"?min(notional,target):target);
 if(!uint(reserve)||!reserve||(side==="short"&&reserve>notional))throw Error("invalid-profit-reserve");
 const q=quote({margin,leverage:BigInt(leverage),side,entry:SOL,mark:SOL,terms,permissionless:false,profitReserve:reserve});
 const effectiveUtil=min(utilization,tier.util);
 return {margin,leverage,side,notional,reserve,minimumLpCapital:ceil(reserve*BPS,effectiveUtil),
   maxGrossProfitRoiBps:reserve*BPS/margin,profitCapMoveBps:ceil(reserve*BPS,notional),
   koMoveBps:(margin*terms.koBps/BPS-q.closeFee)*BPS/notional,
   openFee:q.openFee,closeFee:q.closeFee,minimumAge:tier.age,maxVolatility:tier.vol,effectiveUtil,
   executionAuthorized:false};
}
// Independent oracle evidence determines stress room, not a fixed fraction of D.
// Explicit maximum outstanding profit and loss budget are distinct. Depth is
// a reviewed live floor only; a spot pool balance is never treated as LP cash.
export function compileHighLeveragePolicy({depth,depthFloor,age,volatility,capital,
 reserved=0n,longOi=0n,shortOi=0n,sourceCap=10,marketCap=10,globalCap=100,
 active=false,oracleHealthy=false,margin,leverage,side="long",utilization=4000n,
 profitReserve,evidence,requestedGrossOi,requestedPositionNotional,maxOracleLoss,totalReserveLimit}){
 if(![depth,depthFloor,age,volatility,capital,reserved,longOi,shortOi,requestedGrossOi,requestedPositionNotional,maxOracleLoss,totalReserveLimit].every(uint)||
    ![sourceCap,marketCap,globalCap].every(x=>Number.isInteger(x)&&x>=0&&x<=100)||depthFloor===0n||
    requestedGrossOi===0n||requestedPositionNotional===0n||requestedPositionNotional>MAX_NOTIONAL||maxOracleLoss===0n||
    maxOracleLoss>capital||totalReserveLimit>capital||reserved>capital)throw Error("invalid-high-leverage-policy");
 const target=orderTarget({margin,leverage,side,utilization,profitReserve}), reasons=[];
 if(!active||!oracleHealthy)reasons.push("oracle-or-market-unavailable");
 if(leverage>Math.min(sourceCap,marketCap,globalCap))reasons.push("source-or-market-cap");
 if(age<target.minimumAge)reasons.push("age");
 if(volatility>target.maxVolatility)reasons.push("volatility");
 if(depth<depthFloor)reasons.push("reviewed-depth-floor");
 // Never manufacture source verification from a liquidity/capitalization metric.
 const envelope=evidence?riskEnvelope({...evidence,capital,maxOracleLoss,requestedGrossOi,
   requestedPositionNotional,requestedReserve:totalReserveLimit,utilizationBps:utilization,koBps:terms.koBps,closeBps:terms.closeBps}):null;
 const hasEvidence=envelope?.reason===null&&envelope.tiers.length>0;
 if(!hasEvidence)reasons.push("independent-synchronized-evidence-required");
 const tier=envelope?.tiers.find(t=>leverage<=t.leverage);
 if(hasEvidence&&!tier?.falseKoHeadroom)reasons.push("oracle-error-headroom");
 const gross=hasEvidence?BigInt(envelope.grossOiCeiling):0n;
 const position=min(requestedPositionNotional,gross);
 const totalReserve=min(totalReserveLimit,capital*utilization/BPS);
 const room=max(0n,min(totalReserve-reserved,capital*target.effectiveUtil/BPS-reserved));
 const imbalance=side==="long"?longOi-shortOi:shortOi-longOi;
 const skew=gross/2n; // Explicit proposed directional cap, not a measured attack cost.
 const notionalRoom=max(0n,min(position,gross-longOi-shortOi,skew-imbalance));
 const maxMargin=notionalRoom/BigInt(leverage);
 if(target.notional>notionalRoom||imbalance+target.notional< -skew)reasons.push("notional-or-skew-capacity");
 if(target.reserve>room)reasons.push("profit-reserve-capacity");
 if(maxMargin<MIN_MARGIN)reasons.push("minimum-order-does-not-fit");
 const policy=hasEvidence&&gross>0n&&position>0n&&totalReserve>0n&&skew>0n?{
   maxPositionReserve:totalReserve,maxTotalReserved:totalReserve,maxPositionNotional:position,maxGrossOi:gross,maxSkew:skew,
   minDepth:depthFloor,minAge:3600n,maxVolatility:500n,maxLeverage:Math.min(sourceCap,marketCap,globalCap),utilization
 }:null;
 return {target,policy,maxMarginByNotional:maxMargin,remainingProfitReserve:room,oracleEnvelope:envelope,
   scenarioEligible:reasons.length===0,reasons,executionAuthorized:false};
}
