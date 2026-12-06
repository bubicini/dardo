// Candidate-only source math. No authorization, RPC, keys or signing.
// Separates pricing hypotheses from physical liquidity and LP collateral.
const U64=(1n<<64n)-1n, min=(a,b)=>a<b?a:b;
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const amount=x=>typeof x==="bigint"&&x>=0n&&x<=U64;
const positive=x=>amount(x)&&x>0n;
const ceil=(a,b)=>(a+b-1n)/b;
export function pumpReserveEnvelope({base,quote,virtualQuote,accrued,decimals}){
 check(positive(base)&&positive(quote)&&amount(virtualQuote)&&amount(accrued)&&accrued<quote&&Number.isInteger(decimals)&&decimals>=0&&decimals<=9,"candidate-pump-reserves");
 const physical=quote-accrued,curveGross=quote+virtualQuote,curveNet=physical+virtualQuote;
 check(curveGross<=U64&&curveNet>0n,"candidate-pump-overflow");
 // Two accounting hypotheses, not two independent oracle sources.
 // Keep the range explicit until the upstream swap semantics are proven.
 const scale=10n**BigInt(9+decimals),markLow=curveNet*scale/base,markHigh=curveGross*scale/base;
 check(markLow>0n&&markHigh>=markLow,"candidate-pump-mark");
 const uncertaintyBps=ceil((markHigh-markLow)*10000n,markLow);
 const depth=min(physical,curveNet)*49n/10000n;
 check(depth>0n,"candidate-pump-dust");
 return {physicalQuote:physical,virtualQuote,accrued,curveQuoteLower:curveNet,curveQuoteUpper:curveGross,
  markLower:markLow,markUpper:markHigh,accountingUncertaintyBps:uncertaintyBps,
  candidateDepth:depth,depthScope:"physical-reserve-bounded-49bps-model",markModel:"gross-versus-net-quote-hypotheses",
  executionAuthorized:false};
}
export function dlmmDepthEnvelope({buyQuote,sellQuote,physicalQuote,coveredBins}){
 check(positive(buyQuote)&&positive(sellQuote)&&positive(physicalQuote)&&Number.isInteger(coveredBins)&&coveredBins>0&&coveredBins<=70,"candidate-dlmm-one-sided-or-empty");
 // Count only local MM inventory on each side of the active bin. The
 // estimate excludes unobserved arrays, fees, limit orders and price movement
 // outside the 1% band. It is not a certified execution/manipulation bound.
 const depth=min(min(buyQuote,sellQuote),physicalQuote);
 return {buyQuote,sellQuote,physicalQuote,coveredBins,candidateDepth:depth,
  depthScope:"active-array-mm-only-pre-fee-both-sides",executionAuthorized:false};
}
