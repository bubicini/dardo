// Actual signed oracle ring observations, not swap candles or trading volume.
import { PRICE_MAX } from "@adaptive-perps/sdk/quote";
import { observationPrice, integer } from "./oracle.ts";
import type { DardoAccounts } from "@adaptive-perps/sdk/instructions";
export type MarkPoint = {time:number;price:string;sequence:string};
export function oracleMarkSeries(feed:DardoAccounts["priceFeed"], now:bigint):MarkPoint[] {
  if(feed.sourceValid!==1 || feed.len<1 || feed.len>64 || feed.head<0 || feed.head>=64)return [];
  const rows:MarkPoint[]=[];
  let priorTime=0n,priorSequence=0n;
  for(let i=0;i<feed.len;i++){
    const s=feed.history[(feed.head+64-feed.len+i)%64];
    const t=integer(s.timestamp),sequence=integer(s.sequence),mark=observationPrice(s);
    if(t<=priorTime || t>now || t>BigInt(Number.MAX_SAFE_INTEGER) || sequence<=priorSequence || mark<1n || mark>PRICE_MAX)return [];
    rows.push({time:Number(t),price:String(mark),sequence:String(sequence)});
    priorTime=t;priorSequence=sequence;
  }
  if(priorSequence!==integer(feed.latest.sequence)||priorTime!==integer(feed.latest.timestamp)||rows.at(-1)?.price!==String(observationPrice(feed.latest)))return [];
  return rows;
}
