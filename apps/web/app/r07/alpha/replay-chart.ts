import type {Candle} from "../preview/fixtures";
export const REPLAY_BARS=1440;
export const replayIntervals={"5m":1,"15m":3,"1h":12,"4h":48} as const;
export type ReplayInterval=keyof typeof replayIntervals;
export function seedReplay(mark:number):Candle[]{
 let seed=421,close=mark;
 const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
 const candles:Candle[]=[];
 for(let i=0;i<REPLAY_BARS;i++){
  const open=close*(1+(random()-.5)*.008),high=Math.max(open,close)*(1+random()*.003),low=Math.min(open,close)*(1-random()*.003);
  candles.push([open,high,low,close,.1+random()*.65]);close=open;
 }
 return candles.reverse();
}
export function aggregateReplay(candles:readonly Candle[],clock:number,interval:ReplayInterval){
 const size=replayIntervals[interval],start=1440000000;
 const rows:{time:number;open:number;high:number;low:number;close:number;volume:number}[]=[];
 for(let i=0;i<candles.length;i++){
  const [open,high,low,close,volume]=candles[i];
  if(![open,high,low,close].every(n=>Number.isFinite(n)&&n>0))continue;
  const time=start+Math.floor((clock+i)/size)*size*300,last=rows[rows.length-1];
  if(last?.time===time){last.high=Math.max(last.high,high);last.low=Math.min(last.low,low);last.close=close;last.volume+=volume;}
  else rows.push({time,open,high,low,close,volume});
 }
 return rows;
}
