// Research only: historical disagreement is not a guaranteed future error bound.
// No result can authorize execution or attest source independence.
const BPS=10000n, U64=(1n<<64n)-1n, PRICE_MAX=100_000_000_000_000_000_000_000n;
const min=(a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b, abs=x=>x<0n?-x:x;
const ceil=(n,d)=>(n+d-1n)/d;
const positive=x=>typeof x==='bigint'&&x>0n;
export function riskEnvelope({samples,sourceA,sourceB,independentEvidence=false,bufferBps,
  capital,maxOracleLoss,requestedGrossOi,requestedPositionNotional,requestedReserve,utilizationBps=3000n,
  koBps=8500n,closeBps=6n}) {
  const blocked=reason=>({researchOnly:true,executionAuthorized:false,reason,tiers:[]});
  if(!independentEvidence||typeof sourceA!=='string'||!sourceA||typeof sourceB!=='string'||!sourceB||sourceA===sourceB)
    return blocked('independent-source-evidence-missing');
  if(!Array.isArray(samples)||samples.length<60||samples.length>20000) return blocked('insufficient-synchronized-history');
  if(![bufferBps,capital,maxOracleLoss,requestedGrossOi,requestedPositionNotional,requestedReserve,utilizationBps,koBps,closeBps].every(positive)||
    bufferBps>=BPS||capital>U64||requestedGrossOi>U64||requestedPositionNotional>1_000_000_000_000_000n||
    maxOracleLoss>capital||utilizationBps>6000n||koBps>=BPS||closeBps>=BPS) throw Error('invalid-envelope-input');
  let disagreement=0n;
  for(let i=0;i<samples.length;i++){
    const s=samples[i];
    if(!Number.isSafeInteger(s?.time)||s.time<0||!positive(s.a)||!positive(s.b)||s.a>PRICE_MAX||s.b>PRICE_MAX||
      (i&&(s.time<=samples[i-1].time||s.time-samples[i-1].time>10))) return blocked('invalid-or-gapped-history');
    disagreement=max(disagreement,ceil(abs(s.a-s.b)*BPS,min(s.a,s.b)));
  }
  if(samples.at(-1).time-samples[0].time<300) return blocked('insufficient-history-duration');
  const envelope=disagreement+bufferBps;
  if(envelope>=BPS) return blocked('unbounded-price-error');
  // If both entry and exit may be wrong, combine their worst relative errors.
  // This is an explicit stress scenario, not a lower bound on manipulation cost.
  const roundTripBps=ceil(2n*envelope*BPS,BPS-envelope);
  const grossOi=min(requestedGrossOi,maxOracleLoss*BPS/roundTripBps);
  const reserve=min(requestedReserve,capital*utilizationBps/BPS);
  const positionNotional=min(requestedPositionNotional,grossOi);
  const tiers=[5,10,25,50,100].map(leverage=>{
    const l=BigInt(leverage),koMove=(koBps-l*closeBps)/l;
    // Require room for at least an equal-sized additional honest price move.
    const falseKoHeadroom=koMove>0n&&2n*roundTripBps<koMove;
    return {leverage,koMoveBps:String(max(0n,koMove)),falseKoHeadroom,
      maxMargin:String(positionNotional/l),maxNotional:String(positionNotional),
      scenarioEligible:falseKoHeadroom&&positionNotional/l>=10000n&&reserve>0n};
  });
  return {researchOnly:true,executionAuthorized:false,reason:null,observations:samples.length,
    observedDisagreementBps:String(disagreement),assumedEnvelopeBps:String(envelope),roundTripBps:String(roundTripBps),
    grossOiCeiling:String(grossOi),positionNotionalCeiling:String(positionNotional),totalReserveCeiling:String(reserve),
    scenarioOracleLossCeiling:String(ceil(grossOi*roundTripBps,BPS)),tiers};
}
