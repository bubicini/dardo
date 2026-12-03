// Research-only arithmetic envelope. Not oracle qualification, production admission, or a certified cost bound.
// All values are lamports or integer leverage/basis points. globalRemaining must already subtract all global spent/reserved liabilities.
export function marginEnvelope({depth,capital,budget,spent=0n,reserved=0n,longOI=0n,shortOI=0n,leverage,side="long",utilization=6000n,cap=4n,globalRemaining=(1n<<64n)-1n}) {
  const U64=(1n<<64n)-1n;
  const min=(...v)=>v.reduce((a,b)=>a<b?a:b);
  const max0=x=>x>0n?x:0n;
  const ceil=(n,d)=>(n+d-1n)/d;
  if (![depth,capital,budget,spent,reserved,longOI,shortOI,leverage,utilization,cap,globalRemaining].every(v=>typeof v==="bigint"&&v>=0n&&v<=U64)
      || leverage<1n||leverage>100n||cap<1n||cap>4n||utilization>10000n||!["long","short"].includes(side)) throw new Error("invalid-envelope");
  if (capital===0n||depth===0n||spent+reserved>budget||reserved>capital) return {minMargin:0n,maxMargin:0n};
  const signed=side==="long"?longOI-shortOI:shortOI-longOI;
  const skew=depth/2n;
  const minNotional=max0(-skew-signed);
  const maxNotional=max0(min(depth/4n,min(depth,2n*capital)-longOI-shortOI,skew-signed,1_000_000_000_000_000n,U64-(side==="long"?longOI:shortOI)));
  const remaining=max0(min(capital-reserved,capital*utilization/10000n-reserved,budget-spent-reserved,globalRemaining));
  const maxMargin=min(maxNotional/leverage,remaining/cap);
  const minMargin=ceil(minNotional,leverage)>10_000n?ceil(minNotional,leverage):10_000n;
  return maxMargin<minMargin?{minMargin:0n,maxMargin:0n}:{minMargin,maxMargin};
}
