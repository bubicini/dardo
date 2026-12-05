// Research-only sensitivity, not a policy compiler or independent oracle proof.
const BPS=10000n,U64=(1n<<64n)-1n,MIN_MARGIN=10000000n;
const min=(...a)=>a.reduce((x,y)=>x<y?x:y),ceil=(a,b)=>(a+b-1n)/b;
const uint=x=>typeof x==="bigint"&&x>=0n&&x<=U64;
export function stressSensitivity({capital,reserved,protectedFloor,bucketReserved,longOi,shortOi,limits}){
 const keys=["maxPositionNotional","maxGrossOi","maxPositionReserve","maxTotalReserved","maxSkew","utilizationBps"];
 if(![capital,reserved,protectedFloor,bucketReserved,longOi,shortOi,...keys.map(k=>limits?.[k])].every(uint)||
  capital<reserved+protectedFloor||bucketReserved>reserved||keys.some(k=>!limits[k])||
  limits.utilizationBps>6000n||limits.maxPositionNotional>limits.maxGrossOi||
  limits.maxPositionReserve>limits.maxTotalReserved||limits.maxSkew>limits.maxGrossOi)throw Error("invalid-stress-input");
 const free=capital-reserved-protectedFloor,oi=longOi+shortOi;
 const reserveRoom=min(free,limits.maxTotalReserved>bucketReserved?limits.maxTotalReserved-bucketReserved:0n,
   capital*limits.utilizationBps/BPS>reserved?capital*limits.utilizationBps/BPS-reserved:0n);
 // Error is a hypothetical bound on each of entry and exit, not market volatility.
 // Gross OI counts both paired legs. No offset/LP credit for a pair in this analysis.
 const scenarios=[];
 for(const error of [10n,25n,50n,100n,300n,500n]){
  const roundTrip=ceil(2n*error*BPS,BPS-error);
  for(const lossPct of [100n,500n,1000n]){
   const budget=free*lossPct/BPS;
   const gross=min(limits.maxGrossOi,budget*BPS/roundTrip);
   const room=gross>oi?gross-oi:0n;
   const vaultNotional=min(limits.maxPositionNotional,room),pairNotional=min(limits.maxPositionNotional,room/2n);
   scenarios.push({assumedMarkErrorBps:error,assumedFreeCapitalLossBps:lossPct,roundTripErrorBps:roundTrip,
    assumedLossBudget:budget,grossOiCeiling:gross,existingGrossOi:oi,withinScenario:oi<=gross,
    vaultNotionalCeiling:vaultNotional,pairNotionalPerLegCeiling:pairNotional,
    maxAdditionalGrossError:ceil(room*roundTrip,BPS),minMargin100xVaultNotionalFits:vaultNotional>=100n*MIN_MARGIN,
    minMargin100xPairNotionalFits:pairNotional>=100n*MIN_MARGIN});
  }
 }
 const tiers=[1,5,10,25,50,100].map(leverage=>{
  const l=BigInt(leverage),ko=(8500n-6n*l)/l;
  return {leverage,approxKoMoveBps:ko,minMargin:MIN_MARGIN,minNotional:MIN_MARGIN*l,
   positionReserveCeiling:min(limits.maxPositionReserve,reserveRoom),
   // Two hypothetical price errors can consume the entire KO distance.
   errorHeadroom: [10n,25n,50n,100n,300n,500n].map(e=>({assumedMarkErrorBps:e,roundTripErrorBps:ceil(2n*e*BPS,BPS-e),belowKoDistance:ceil(2n*e*BPS,BPS-e)<ko}))};
 });
 return {freeCapital:free,reserveRoom,scenarios,tiers,independentSourceProven:false,policyRecommended:false,executionAuthorized:false};
}
