// Commercial onboarding queue, deliberately independent from trading admission.
const positive=x=>typeof x==="number"&&Number.isFinite(x)&&x>0;
const address=x=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x);
const safe=x=>Number.isSafeInteger(x)&&x>=0;
const cmp=(a,b)=>Number(b!==null)-Number(a!==null)||(a!==null&&b!==null?b-a:0);
const knownVenue=(r,best)=>{
 if(r.launchpad==="pump.fun")return "pumpswap";
 if(best?.dex==="meteora")return "meteora";
 if(best?.dex==="raydium")return "raydium";
 return "venue-unresolved";
};
export function buildReleaseCommercialQueue(commercial,reserve,{now=Date.now()}={}){
 if(!safe(now)||!safe(commercial?.observedAt)||commercial.observedAt>now||!Array.isArray(commercial.rows)||commercial.rows.length>4096||
  !Array.isArray(reserve?.rows)||reserve.rows.length>256||reserve.executionAuthorized!==false||commercial.executionAuthorized!==false)throw Error("commercial-queue-input");
 const sourceRows=new Map();
 for(const e of reserve.rows){
  if(!address(e.mint)||sourceRows.has(e.mint)||e.executionAuthorized!==false)throw Error("commercial-queue-reserve-identity");
  sourceRows.set(e.mint,e);
 }
 const seen=new Set(),queue=[];
 for(const r of commercial.rows){
  if(!address(r.mint)||seen.has(r.mint)||!["pump.fun","stonkFUN"].includes(r.launchpad))throw Error("commercial-queue-market-identity");
  seen.add(r.mint);
  const b=r.best,validPair=b&&address(b.pair)&&address(b.quoteMint);
  const cap=validPair&&positive(b.marketCapUsd)?b.marketCapUsd:null;
  const liquidity=validPair&&positive(b.poolLiquidityUsd)?b.poolLiquidityUsd:null;
  const volume=validPair&&positive(b.volume24hUsd)?b.volume24hUsd:null;
  const e=sourceRows.get(r.mint),samePool=e&&e.pool===b?.pair;
  let task;
  if(r.launchpad==="pump.fun"){
   task=!samePool?"verify-canonical-pump-source":e.strictSourceCompatible===true?"review-backed-economic-policy":
    e.mode==="boosted-observation"?"implement-reviewed-virtual-reserve-source":"resolve-pump-source-mode";
  }else{
   task=knownVenue(r,b)==="meteora"?(b.solQuoted?"implement-reviewed-dlmm-source":"implement-reviewed-dlmm-and-quote-source"):
     knownVenue(r,b)==="raydium"?"verify-raydium-layout-and-quote-source":"resolve-venue";
  }
  const missing=[];if(cap===null)missing.push("market-cap");if(liquidity===null)missing.push("liquidity");if(volume===null)missing.push("volume24h");
  queue.push({mint:r.mint,symbol:r.symbol,launchpad:r.launchpad,venue:knownVenue(r,b),pair:validPair?b.pair:null,
   quoteMint:validPair?b.quoteMint:null,marketCapUsd:cap,poolLiquidityUsd:liquidity,volume24hUsd:volume,
   commercialObservedAt:commercial.observedAt,commercialAgeMs:now-commercial.observedAt,commercialMetricsStale:now-commercial.observedAt>90000,
   missingMetrics:missing,liquidityScreen:liquidity===null?"unknown":liquidity>=10000?"pass-reported":"below-10000-reported",
   sourceTask:task,sourceEvidence:samePool?{mode:e.mode,strictSourceCompatible:e.strictSourceCompatible===true,depthLamports:e.depthLamports,
     observedLiquidityEstimate:e.estimatedGrossSpotLiquidityUsdAtLastSample,coherentSamples:e.model?.highCapSamples,evaluableSamples:e.model?.evaluable,
     actualSignedOracleAvailabilityProven:false}:null,executionAuthorized:false});
 }
 // Exact lexical business priority: cap first, then liquidity, then 24h volume.
 // Missing cap never replaced by FDV/supply estimate, and a source blocker
 // does not move a commercially important market behind smaller tokens.
 queue.sort((a,b)=>cmp(a.marketCapUsd,b.marketCapUsd)||cmp(a.poolLiquidityUsd,b.poolLiquidityUsd)||cmp(a.volume24hUsd,b.volume24hUsd)||a.mint.localeCompare(b.mint));
 return queue.map((r,i)=>({...r,commercialRank:i+1}));
}
