import type {Candle} from "../preview/fixtures";
export const REPLAY_BARS=7200;
export const REPLAY_BASE_SECONDS=60;
export const REPLAY_TICK_MS=2000;
export const REPLAY_TICKS_PER_BAR=6;
export const replayIntervals={"1m":1,"3m":3,"5m":5,"15m":15,"30m":30,"1h":60,"4h":240,"1d":1440} as const;
export type ReplayInterval=keyof typeof replayIntervals;
export function seedReplay(mark:number):Candle[]{
 let seed=421,close=mark;
 const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
 const candles:Candle[]=[];
 for(let i=0;i<REPLAY_BARS;i++){
  const open=close*(1+(random()-.5)*.0036),high=Math.max(open,close)*(1+random()*.0015),low=Math.min(open,close)*(1-random()*.0015);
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
  const time=start+Math.floor((clock+i)/size)*size*REPLAY_BASE_SECONDS,last=rows[rows.length-1];
  if(last?.time===time){last.high=Math.max(last.high,high);last.low=Math.min(last.low,low);last.close=close;last.volume+=volume;}
  else rows.push({time,open,high,low,close,volume});
 }
 return rows;
}

export function appendReplayTick(previous:readonly Candle[],tick:Candle,newBar:boolean):Candle[]{
 if(newBar||!previous.length)return [...previous.slice(-(REPLAY_BARS-1)),tick];
 const last=previous[previous.length-1];const merged:Candle=[last[0],Math.max(last[1],tick[1]),Math.min(last[2],tick[2]),tick[3],last[4]+tick[4]];
 return [...previous.slice(0,-1),merged];
}
