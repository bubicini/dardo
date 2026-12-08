import type {Candle} from "../preview/fixtures";
export const REPLAY_BARS=7200;
export const REPLAY_BASE_SECONDS=60;
export const REPLAY_TICK_MS=1000;
export const REPLAY_TICKS_PER_BAR=60;
export const REPLAY_SECOND_BARS=3600;
// Interval units are seconds, including the original minute and daily options.
export const replayIntervals={"1s":1,"15s":15,"30s":30,"1m":60,"3m":180,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400,"1d":86400} as const;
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
export function aggregateReplay(candles:readonly Candle[],clock:number,interval:ReplayInterval,baseSeconds=REPLAY_BASE_SECONDS){
 const size=replayIntervals[interval],start=1440000000;
 const rows:{time:number;open:number;high:number;low:number;close:number;volume:number}[]=[];
 for(let i=0;i<candles.length;i++){
  const [open,high,low,close,volume]=candles[i];
  if(![open,high,low,close].every(n=>Number.isFinite(n)&&n>0))continue;
  const time=start+Math.floor((clock+i)*baseSeconds/size)*size,last=rows[rows.length-1];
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

// Alpha is synthetic. Derive one-second seed candles from the same minute tape,
// preserving each minute's OHLCV and endpoint instead of inventing a second price feed.
export type ReplayTape={minutes:Candle[];seconds:Candle[];ticks:number};
export function seedReplayTape(mark:number):ReplayTape{
 const minutes=seedReplay(mark),seconds:Candle[]=[];
 for(const [open,high,low,close,volume] of minutes.slice(-REPLAY_SECOND_BARS/60)){
  const anchors=[open,high,low,close];
  let previous=open;
  for(let i=1;i<=60;i++){
   const segment=Math.min(2,Math.floor((i-1)/20)),fraction=(i-segment*20)/20;
   const next=i%20===0?anchors[segment+1]:anchors[segment]+(anchors[segment+1]-anchors[segment])*fraction;
   seconds.push([previous,Math.max(previous,next),Math.min(previous,next),next,volume/60]);
   previous=next;
  }
 }
 return {minutes,seconds,ticks:0};
}
export function advanceReplayTape(tape:ReplayTape,tick:Candle):ReplayTape{
 return {minutes:appendReplayTick(tape.minutes,tick,tape.ticks%REPLAY_TICKS_PER_BAR===0),seconds:[...tape.seconds.slice(-(REPLAY_SECOND_BARS-1)),tick],ticks:tape.ticks+1};
}
export function replayTapeRows(tape:ReplayTape|undefined,interval:ReplayInterval){
 if(!tape)return [];
 if(replayIntervals[interval]<60)return aggregateReplay(tape.seconds,REPLAY_BARS*60-REPLAY_SECOND_BARS+tape.ticks,interval,1);
 return aggregateReplay(tape.minutes,Math.ceil(tape.ticks/REPLAY_TICKS_PER_BAR),interval);
}
