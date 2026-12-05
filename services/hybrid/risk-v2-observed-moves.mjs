// Research-only statistics of actual indexed trades, never oracle evidence.
const ceil=(a,b)=>(a+b-1n)/b;
export function observedMoves(rows,seconds){
 if(![30,300].includes(seconds)||!Array.isArray(rows))throw Error("invalid-replay");
 const windows=new Map();let previous=-1;
 for(const row of rows){
  if(!Number.isSafeInteger(row.time)||row.time<previous||row.time<0||typeof row.price!=="string"||!/^\d+$/.test(row.price)||BigInt(row.price)<=0n)throw Error("invalid-trade");
  previous=row.time;const p=BigInt(row.price),t=Math.floor(row.time/seconds)*seconds;
  let w=windows.get(t);if(!w){w={low:p,high:p,n:0};windows.set(t,w);}
  w.n++;if(p<w.low)w.low=p;if(p>w.high)w.high=p;
 }
 const ranges=[...windows.values()].filter(w=>w.n>=2).map(w=>ceil((w.high-w.low)*10000n,w.low)).sort((a,b)=>a<b?-1:a>b?1:0);
 const quantile=p=>ranges.length?String(ranges[Math.ceil(ranges.length*p)-1]):null;
 return {seconds,observedWindows:windows.size,multiTradeWindows:ranges.length,singleTradeWindows:windows.size-ranges.length,
 rangeBps:{p50:quantile(.5),p95:quantile(.95),max:quantile(1)},
 exceeding:Object.fromEntries([25,32,47,75,100,300,500,1000].map(b=>[String(b),ranges.filter(x=>x>BigInt(b)).length])),
 complete:false,researchOnly:true,executionAuthorized:false};
}
