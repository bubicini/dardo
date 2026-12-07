// Browser-only presentation cache. Never an execution price or authorization.
export function createNativeSeriesCache(limit=12){
  if(!Number.isSafeInteger(limit)||limit<1)throw Error("Invalid cache limit");
  const entries=new Map();
  const key=(mint,timeframe)=>mint+":"+timeframe;
  return Object.freeze({
    get:(mint,timeframe)=>entries.get(key(mint,timeframe))??null,
    put(snapshot){
      const id=key(snapshot.mint,snapshot.timeframe);
      entries.delete(id);entries.set(id,snapshot);
      while(entries.size>limit)entries.delete(entries.keys().next().value);
    }
  });
}
export function mergeNativeSnapshot(baseline,part,tail){
  if(!tail)return part;
  if(!baseline||baseline.mint!==part.mint||baseline.timeframe!==part.timeframe)return null;
  const start=part.candles[0]?.time??Infinity;
  return {...part,candles:[...baseline.candles.filter(row=>row.time<start),...part.candles].slice(-420)};
}
