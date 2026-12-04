// Shadow-only candidate admission. Never imported by signer, relay, UI
// execution or on-chain programs. A display liquidity floor is NOT proof
// of an economic manipulation bound.
const SOL=1_000_000_000n, BPS=10000n;
const min=(...x)=>x.reduce((a,b)=>a<b?a:b);
const TIERS=[5,10,25,50,100];
export function shadowPolicy({usable,depth,solUsdCents,capital,reserved=0n,longOi=0n,shortOi=0n,side="long",
  profitCap=4n,openBps=6n,closeBps=6n,koBps=8500n,sourceCap=10,marketCap=100,globalCap=100,independentSourcesVerified=false,
  authenticated=false,oracleHealthy=false,age=0n,volatilityBps=0n,
  // External stress-derived aggregate exposure budget, not assumed from TVL.
  stressProfitBudget=null}){
  if([usable,depth,capital,reserved,longOi,shortOi,profitCap,openBps,closeBps,koBps,age,volatilityBps]
    .some(x=>typeof x!=="bigint"||x<0n)||profitCap<1n||profitCap>4n||reserved>capital||
    koBps<=0n||koBps>=BPS||openBps>BPS||closeBps>BPS||!["long","short"].includes(side)||
    [sourceCap,marketCap,globalCap].some(x=>!Number.isInteger(x)||x<0||x>100))throw Error("invalid-shadow-policy");
  if(solUsdCents!==null&&(typeof solUsdCents!=="bigint"||solUsdCents<=0n))throw Error("invalid-usd-reference");
  const liquidityCents=solUsdCents===null?null:2n*usable*solUsdCents/SOL;
  const listingFloor=liquidityCents===null?null:liquidityCents>=1_000_000n;
  // Conservative matched-value liquidity approximation, not reported TVL.
  // USD reference is diagnostic only; no execution authorization.
  const stressValid=typeof stressProfitBudget==="bigint"&&stressProfitBudget>=0n;
  const availableProfit=stressValid&&stressProfitBudget>reserved?stressProfitBudget-reserved:0n;
  const openInterest=longOi+shortOi;
  const remainingOI=min(depth,capital*2n)>openInterest?min(depth,capital*2n)-openInterest:0n;
  const imbalance=side==="long"?longOi-shortOi:shortOi-longOi;
  const skewCapacity=depth/2n-imbalance;
  const directionalUpper=skewCapacity>0n?skewCapacity:0n;
  const directionalLower=-depth/2n-imbalance>0n?-depth/2n-imbalance:0n;
  const remainingReserve=capital*3000n/BPS>reserved?capital*3000n/BPS-reserved:0n;
  const rows=TIERS.map(leverage=>{
    const l=BigInt(leverage);
    // Smaller positions can fit thinner markets; retain existing per-trade
    // and aggregate limits and a conservative 30% LP reserve utilization.
    const maxMargin=min(depth/4n/l,remainingOI/l,directionalUpper/l,remainingReserve/profitCap,availableProfit/profitCap);
    const minMargin=directionalLower>10000n*l?(directionalLower+l-1n)/l:10000n;
    const reasons=[];
    if(listingFloor!==true)reasons.push(listingFloor===null?"usd-reference-unverified":"below-listing-floor");
    if(!authenticated||!oracleHealthy)reasons.push("source-not-execution-ready");
    if(leverage>sourceCap||leverage>marketCap||leverage>globalCap||(leverage>10&&!independentSourcesVerified))reasons.push("source-or-market-cap");
    const minAge=[3600n,21600n,86400n,604800n,2592000n][TIERS.indexOf(leverage)];
    if(age<minAge)reasons.push("source-age");
    // Do not invent higher-leverage volatility thresholds.
    const vol=[500n,300n,150n,75n,25n][TIERS.indexOf(leverage)];
    if(volatilityBps>vol)reasons.push("volatility");
    if(!stressValid)reasons.push("missing-validated-stress-budget");
    if(maxMargin<minMargin)reasons.push("capacity");
    if(closeBps*l>=koBps)reasons.push("fee-knockout");
    return {leverage,minMargin:String(minMargin),maxMargin:String(maxMargin),
      depthOnlyMarginCeiling:String(depth/4n/l),reasons,shadowEligible:reasons.length===0};
  });
  return {liquidityCents:liquidityCents===null?null:String(liquidityCents),listingFloor,
    rows,executionAuthorized:false};
}
