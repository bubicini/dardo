// Shadow-only candidate admission. Never imported by signer, relay, UI
// execution or on-chain programs. A display liquidity floor is NOT proof
// of an economic manipulation bound.
const SOL=1_000_000_000n, BPS=10000n;
const min=(...x)=>x.reduce((a,b)=>a<b?a:b);
const TIERS=[5,10,25,50,100];
export function shadowPolicy({usable,depth,solUsdCents,capital,reserved=0n,openInterest=0n,
  profitCap=4n,openBps=6n,closeBps=6n,koBps=8500n,sourceCap=10,marketCap=100,
  authenticated=false,oracleHealthy=false,age=0n,volatilityBps=0n,
  // External stress-derived aggregate exposure budget, not assumed from TVL.
  stressProfitBudget=null}){
  if([usable,depth,capital,reserved,openInterest,profitCap,openBps,closeBps,koBps,age,volatilityBps]
    .some(x=>typeof x!=="bigint"||x<0n)||profitCap<1n||profitCap>4n||reserved>capital||
    koBps<=0n||koBps>=BPS||openBps>BPS||closeBps>BPS)throw Error("invalid-shadow-policy");
  if(solUsdCents!==null&&(typeof solUsdCents!=="bigint"||solUsdCents<=0n))throw Error("invalid-usd-reference");
  const liquidityCents=solUsdCents===null?null:2n*usable*solUsdCents/SOL;
  const listingFloor=liquidityCents===null?null:liquidityCents>=1_000_000n;
  // Conservative matched-value liquidity approximation, not reported TVL.
  // USD reference is diagnostic only; no execution authorization.
  const stressValid=typeof stressProfitBudget==="bigint"&&stressProfitBudget>=0n;
  const availableProfit=stressValid&&stressProfitBudget>reserved?stressProfitBudget-reserved:0n;
  const remainingOI=min(depth,capital*2n)>openInterest?min(depth,capital*2n)-openInterest:0n;
  const remainingReserve=capital*3000n/BPS>reserved?capital*3000n/BPS-reserved:0n;
  const rows=TIERS.map(leverage=>{
    const l=BigInt(leverage);
    // Smaller positions can fit thinner markets; retain existing per-trade
    // and aggregate limits and a conservative 30% LP reserve utilization.
    // Worst-case directional skew must also be applied by actual admission.
    const maxMargin=min(depth/4n/l,remainingOI/l,remainingReserve/profitCap,availableProfit/profitCap);
    const reasons=[];
    if(listingFloor!==true)reasons.push(listingFloor===null?"usd-reference-unverified":"below-listing-floor");
    if(!authenticated||!oracleHealthy)reasons.push("source-not-execution-ready");
    if(leverage>sourceCap||leverage>marketCap)reasons.push("source-or-market-cap");
    if(age<3600n)reasons.push("source-age");
    // Do not invent higher-leverage volatility thresholds.
    const vol=[500n,300n,150n,75n,25n][TIERS.indexOf(leverage)];
    if(volatilityBps>vol)reasons.push("volatility");
    if(!stressValid)reasons.push("missing-validated-stress-budget");
    if(maxMargin<10000n)reasons.push("capacity");
    if(closeBps*l>=koBps)reasons.push("fee-knockout");
    return {leverage,maxMargin:String(maxMargin),reasons,shadowEligible:reasons.length===0};
  });
  return {liquidityCents:liquidityCents===null?null:String(liquidityCents),listingFloor,
    rows,executionAuthorized:false};
}
