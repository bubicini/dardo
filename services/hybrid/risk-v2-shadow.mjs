// Risk V2 shadow assessment only. Mirrors the candidate Rust admission
// rules; never returns instructions, changes policy, or authorizes execution.
// Inputs are explicit stress assumptions, not inferred from display history.
const U64=(1n<<64n)-1n, MAX_NOTIONAL=1_000_000_000_000_000n;
const tiers=[[5,3600n,500n,3000n],[10,21600n,300n,4000n],[25,86400n,150n,5000n],[50,604800n,75n,5500n],[100,2592000n,25n,6000n]];
const positive=x=>typeof x==="bigint"&&x>0n&&x<=U64;
const uint=x=>typeof x==="bigint"&&x>=0n&&x<=U64;
const min=(...a)=>a.reduce((x,y)=>x<y?x:y),abs=x=>x<0n?-x:x;
export function shadowAdmissionV2(s,l,request,e){
 const reject=reason=>({eligible:false,reason,policyVersion:2,researchOnly:true,executionAuthorized:false});
 if(!e||e.markIntegrity!==true||!positive(e.stressPositionNotional)||!positive(e.stressGrossOi))return reject("missing-evidence");
 if(!s||s.healthy!==true||!positive(s.capital)||![s.reserved,s.longOi,s.shortOi,s.depth,s.age,s.volatilityBps].every(uint))return reject("unusable-market");
 if(!l||![l.maxPositionNotional,l.maxPositionReserve,l.maxTotalReserved,l.maxGrossOi,l.maxSkew,l.minDepth,l.minAge,l.utilizationBps].every(positive)||
 l.maxPositionNotional>MAX_NOTIONAL||l.maxPositionNotional>l.maxGrossOi||l.maxPositionReserve>l.maxTotalReserved||l.maxSkew>l.maxGrossOi||l.minAge<3600n||l.utilizationBps>6000n||
 !uint(l.maxVolatilityBps)||l.maxVolatilityBps>500n||!Number.isInteger(l.maxLeverage)||l.maxLeverage<1||l.maxLeverage>100)return reject("invalid-policy");
 if(!request||!["vault","pair"].includes(request.route)||!positive(request.notional)||request.notional>min(l.maxPositionNotional,e.stressPositionNotional))return reject("position-size");
 if(s.depth<l.minDepth||s.age<l.minAge)return reject("depth-or-age");
 const caps=[s.globalCap,s.marketCap,s.sourceCap,l.maxLeverage];
 if(caps.some(x=>!Number.isInteger(x)||x<0||x>100))return reject("invalid-cap");
 const cap=Math.min(...caps),leverage=[request.leverage,...(request.route==="pair"?[request.makerLeverage]:[])];
 const selected=leverage.map(v=>tiers.find(t=>Number.isInteger(v)&&v>=1&&v<=cap&&v<=t[0]));
 if(selected.some(t=>!t||s.age<t[1]))return reject("source-or-age-cap");
 const reserves=[request.reserve,...(request.route==="pair"?[request.makerReserve]:[])];
 if(reserves.some(r=>!positive(r)||r>l.maxPositionReserve))return reject("position-reserve");
 let long=s.longOi,short=s.shortOi;
 if(request.route==="pair"){long+=request.notional;short+=request.notional;}
 else{
  if(request.side==="long")long+=request.notional;
  else if(request.side==="short")short+=request.notional;
  else return reject("invalid-side");
  const reserved=s.reserved+request.reserve;
  if(reserved>s.capital||reserved>l.maxTotalReserved||reserved*10000n>s.capital*min(l.utilizationBps,selected[0][3]))return reject("shared-reserve");
 }
 if(long+short>min(l.maxGrossOi,e.stressGrossOi)||abs(long-short)>l.maxSkew)return reject("exposure");
 return {eligible:true,reason:null,policyVersion:2,researchOnly:true,executionAuthorized:false};
}
