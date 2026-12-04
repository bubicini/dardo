// Research candidate only. Never used to authorize a real transaction.
// Monetary values are lamports; explicit independently established risk budgets
// must be supplied. No assumption that an AMM reserve is insurance capital.
const BPS = 10000n, MIN_MARGIN = 10000n, MAX_NOTIONAL = 1000000000000000n, U64_MAX = (1n<<64n)-1n;
const min = (...v) => v.reduce((a,b)=>a<b?a:b);
const pos = n => n > 0n ? n : 0n;
const ceil = (a,b) => (a+b-1n)/b;
const abs = a => a<0n?-a:a;
const uint = n => typeof n === 'bigint' && n>=0n;
export function capacityV2({capital,reserved,longOi,shortOi,side,leverage,profitCap=4n,profitReserve=null,
  closeBps=6n,openBps=6n,koBps=8500n,usable,solUsdCents=null,
  sourceCap=10,marketCap=100,globalCap=100,independentSourcesVerified=false,
  sourceHealthy=false,listingVerified=false,budget=null}) {
  if (![capital,reserved,longOi,shortOi,profitCap,closeBps,openBps,koBps,usable].every(uint) ||
    reserved>capital || profitCap<1n || profitCap>4n || (profitReserve!==null&&(!uint(profitReserve)||profitReserve===0n||profitReserve>U64_MAX)) || closeBps>BPS || openBps>BPS || koBps<=0n || koBps>=BPS ||
    !['long','short'].includes(side) || !Number.isInteger(leverage) || leverage<1 || leverage>100 ||
    ![sourceCap,marketCap,globalCap].every(v=>Number.isInteger(v)&&v>=0&&v<=100) ||
    (solUsdCents!==null&&(!uint(solUsdCents)||solUsdCents===0n))) throw Error('invalid-capacity-input');
  const l=BigInt(leverage), depth=usable*49n/BPS;
  const estimatedLiquidityCents=solUsdCents===null?null:2n*usable*solUsdCents/1000000000n;
  const reasons=[];
  if (!listingVerified || estimatedLiquidityCents===null || estimatedLiquidityCents<1000000n) reasons.push('listing-not-verified');
  if (!sourceHealthy) reasons.push('source-unhealthy');
  if (leverage>Math.min(sourceCap,marketCap,globalCap) || (leverage>10&&!independentSourcesVerified)) reasons.push('source-or-market-cap');
  const legacyDepthMargin=depth/4n/l;
  const fields=['maxPositionNotional','maxGrossOi','maxSkew','maxLongOi','maxShortOi','aggregateProfitLimit','stressLossLimit','existingStressLoss','stressMoveBps','utilizationBps'];
  if (!budget || !fields.every(k=>uint(budget[k])) || budget.stressMoveBps===0n || budget.stressMoveBps>100000n ||
    budget.utilizationBps>BPS || budget.existingStressLoss>budget.stressLossLimit) {
    return {executionAuthorized:false,shadowEligible:false,reasons:[...reasons,'risk-budget-unavailable'],
      legacyDepthMargin:String(legacyDepthMargin),maxMargin:'0',maxNotional:'0'};
  }
  const b=budget;
  // The stress loss bound is for the incremental position. For existing
  // positions, use a separately conservatively computed scenario loss, not
  // an estimate based on current OI and an unknown entry price.
  const stressRoom=b.stressLossLimit-b.existingStressLoss;
  const reserveRoom=min(capital-reserved,pos(capital*b.utilizationBps/BPS-reserved),pos(b.aggregateProfitLimit-reserved));
  const imbalance=side==='long'?longOi-shortOi:shortOi-longOi;
  const sideOi=side==='long'?longOi:shortOi;
  const sideLimit=side==='long'?b.maxLongOi:b.maxShortOi;
  const notionalRoom=min(MAX_NOTIONAL,b.maxPositionNotional,pos(b.maxGrossOi-longOi-shortOi),pos(b.maxSkew-imbalance),pos(sideLimit-sideOi));
  // min(cap*margin, ceil(notional*shock/BPS)) <= stressRoom.
  // Both branches monotone. Their feasible union has the larger upper bound.
  const stressByCap=stressRoom/profitCap;
  const stressByMove=stressRoom*BPS/(l*b.stressMoveBps);
  const stressMargin=profitReserve===null?(stressByCap>stressByMove?stressByCap:stressByMove):
    profitReserve<=stressRoom?notionalRoom/l:stressByMove;
  const reserveMargin=profitReserve===null?reserveRoom/profitCap:
    profitReserve<=reserveRoom?U64_MAX-profitReserve:0n;
  const maxMargin=min(notionalRoom/l,reserveMargin,stressMargin);
  const skewMinimum=ceil(pos(-b.maxSkew-imbalance),l);
  const shortMinimum=profitReserve!==null&&side==='short'?ceil(profitReserve,l):0n;
  const minMargin=[MIN_MARGIN,skewMinimum,shortMinimum].reduce((a,b)=>a>b?a:b);
  // Close fee and KO budget checked at both candidate and minimum margin.
  // If leverage makes fees consume KO, no margin can repair it.
  if (closeBps*l>=koBps) reasons.push('fee-knockout');
  if (maxMargin<minMargin) reasons.push('capacity');
  if (maxMargin>0n && ceil(maxMargin*l*closeBps,BPS)>=maxMargin*koBps/BPS) reasons.push('fee-rounding');
  const notional=maxMargin*l, reserve=maxMargin===0n?0n:profitReserve??maxMargin*profitCap;
  const incrementalStress=min(reserve,ceil(notional*b.stressMoveBps,BPS));
  return {executionAuthorized:false,shadowEligible:reasons.length===0,reasons,
    estimatedLiquidityCents:estimatedLiquidityCents===null?null:String(estimatedLiquidityCents),
    legacyDepthMargin:String(legacyDepthMargin),minMargin:String(minMargin),maxMargin:String(maxMargin),
    maxNotional:String(notional),reserve:String(reserve),incrementalStress:String(incrementalStress),
    openingFee:String(ceil(notional*openBps,BPS)),closingFee:String(ceil(notional*closeBps,BPS)),
    budgetStatus:'hypothetical-not-authenticated'};
}
