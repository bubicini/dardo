// Rank only verified recent swap evidence, never infer unobserved volume.
export function rankActivity(rows) {
  return [...rows].sort((a,b)=>{
    const av=BigInt(a.observedQuote),bv=BigInt(b.observedQuote);
    if(av!==bv)return av>bv?-1:1;
    if(a.swaps!==b.swaps)return b.swaps-a.swaps;
    return a.mint.localeCompare(b.mint);
  });
}
export function activitySample(mint,events,{from,through,checked,excluded}) {
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(through)||from>=through||
    !Number.isSafeInteger(checked)||checked<0||!Number.isSafeInteger(excluded)||excluded<0||excluded>checked)
    throw Error("invalid-activity-window");
  const seen=new Set();let sum=0n,swaps=0,last=null;
  for(const e of events){
    if(e.kind==="boost-buy-burn"||e.amountProof!=="spl-cpi"||e.time<from||e.time>through||
      !Number.isSafeInteger(e.time)||!Number.isSafeInteger(e.outer)||!Number.isSafeInteger(e.inner)||
      typeof e.signature!=="string"||typeof e.quote!=="string"||!/^\d+$/.test(e.quote))continue;
    const key=[e.signature,e.outer,e.inner].join(":");
    if(seen.has(key))continue;
    const quote=BigInt(e.quote);if(quote<=0n)continue;
    seen.add(key);sum+=quote;swaps++;last=Math.max(last??0,e.time);
  }
  return {mint,observedQuote:String(sum),swaps,last,from,through,checked,excluded,coverage:"sample-only",executionAuthorized:false};
}
