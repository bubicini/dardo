import type {Candle} from "../preview/fixtures";
// Deterministic pseudo-random stream by market and absolute step, independent of
// positions, leverage, wallet balance or PnL. Non-periodic regimes and shocks.
function unit(market:string,tick:number,salt:number):number{
 let n=(tick^salt)>>>0;
 for(let i=0;i<market.length;i++)n=Math.imul(n^market.charCodeAt(i),16777619)>>>0;
 n=Math.imul(n^(n>>>16),0x7feb352d)>>>0;n=Math.imul(n^(n>>>15),0x846ca68b)>>>0;
 return ((n^(n>>>16))>>>0)/4294967296;
}
export function replayStep(market:string,tick:number):number{
 const regime=Math.floor(tick/17);
 const drift=(unit(market,regime,131)-.5)*24;
 const volatility=20+unit(market,regime,971)*65;
 const noise=(unit(market,tick,51)+unit(market,tick,263)-1)*volatility;
 const shock=unit(market,tick,613)<.055?(unit(market,tick,701)-.5)*150:0;
 const bps=Math.max(-110,Math.min(110,Math.round(drift+noise+shock)));
 return bps|| (unit(market,tick,817)<.5?-1:1);
}
export function replayCandle(market:string,tick:number,open:number,close:number):Candle{
 const body=Math.abs(close/open-1);
 const wick=.00015+body*.55;
 const high=Math.max(open,close)*(1+unit(market,tick,331)*wick);
 const low=Math.min(open,close)*(1-unit(market,tick,733)*wick);
 return [open,high,low,close,Math.min(1,.10+unit(market,tick,991)*.36+body*40)];
}
