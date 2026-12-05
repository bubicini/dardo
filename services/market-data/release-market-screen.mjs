// R3 commercial screening, not execution eligibility. Inputs come from
// the existing verified native market-data cache, no external HTTP pricing.
const U64=(1n<<64n)-1n, S=1000000000n;
const integer=(v)=>typeof v==="string"&&/^(0|[1-9][0-9]{0,19})$/.test(v)&&BigInt(v)<=U64?BigInt(v):null;
const safe=(n)=>Number.isSafeInteger(n)&&n>=0;
const key=x=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x);
const sig=x=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(x);
export function screenReleaseMarket({market:m,proof,fx,activity,now=Date.now()}){
 const reasons=[];
 const r=m?.reference,quote=integer(r?.quote),depth=integer(r?.depth),base=integer(r?.base);
 if(!safe(now)||!key(m?.mint)||!key(m?.pool)||!proof||proof.mint!==m.mint||proof.pool!==m.pool||!sig(proof.signature)||!safe(proof.slot)||!safe(proof.time)||!proof.time||proof.time>now/1000)reasons.push("migration-proof-unavailable");
 if(!r||!safe(r.slot)||!safe(r.observedAt)||r.slot<(proof?.slot??Infinity)||r.observedAt>now+5000||now-r.observedAt>90000||quote===null||quote===0n||depth===null||depth===0n||base===null||base===0n)reasons.push("reserve-observation-unavailable");
 if(m?.poolMode!=="standard-observation")reasons.push("standard-pool-unverified");
 if(m?.mintAuthorityRevoked!==true)reasons.push("mint-authority-unverified");
 const validFx=fx?.source==="pyth-solana-account"&&fx.executionAuthorized===false&&safe(fx.publishTime)&&safe(fx.observedTime)&&safe(fx.context)&&fx.context>0&&Math.abs(now/1000-fx.publishTime)<=125&&fx.observedTime<=now/1000+5&&now/1000-fx.observedTime<=125&&Number.isFinite(fx.usd)&&fx.usd>=0.01&&fx.usd<=100000;
 if(!validFx)reasons.push("sol-usd-unavailable");
 // Standard pool quote-side value doubled is an approximate spot TVL at
 // its own mark, not effective depth, circulating cap, or LP payout capital.
 // Never use boosted/unknown reserves for this estimate.
 const estimatedSpotLiquidityUsd=!reasons.length?2*Number(quote)/Number(S)*fx.usd:null;
 if(estimatedSpotLiquidityUsd!==null&&estimatedSpotLiquidityUsd<10000)reasons.push("spot-liquidity-below-10000");
 const indexed=integer(activity?.indexedVolume1hLamports),count=activity?.indexedTrades1h;
 const active=indexed!==null&&indexed>0n&&safe(count)&&count>0;
 if(!active)reasons.push("recent-indexed-activity-unavailable");
 return {mint:m?.mint??null,symbol:typeof m?.symbol==="string"?m.symbol.slice(0,32):null,pool:m?.pool??null,
  referenceSlot:r?.slot??null,referenceAgeMs:safe(r?.observedAt)?now-r.observedAt:null,
  estimatedSpotLiquidityUsd,conservativeDepthLamports:depth===null?null:String(depth),
  indexedVolume1hLamports:indexed===null?null:String(indexed),indexedTrades1h:safe(count)?count:null,
  activityComplete:activity?.complete===true,commercialScreenPass:reasons.length===0,reasons,
  sourceTopology:"not-proven-by-catalog",economicPolicyApproved:false,executionAuthorized:false};
}
export function rankReleaseMarkets(rows){
 return [...rows].sort((a,b)=>Number(b.commercialScreenPass)-Number(a.commercialScreenPass)||
  (BigInt(b.indexedVolume1hLamports??"0")>BigInt(a.indexedVolume1hLamports??"0")?1:BigInt(b.indexedVolume1hLamports??"0")<BigInt(a.indexedVolume1hLamports??"0")?-1:0)||
  (b.estimatedSpotLiquidityUsd??0)-(a.estimatedSpotLiquidityUsd??0)||String(a.mint).localeCompare(String(b.mint)));
}
