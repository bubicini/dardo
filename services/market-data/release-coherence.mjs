// Trade-print coherence proxy, NOT reserve marks or authenticated feed replay.
// Do not infer availability during gaps, or from carried-forward stale prints.
const abs=x=>x<0n?-x:x;
const within=(a,b,bps)=>b>0n&&abs(a-b)*10000n<=b*bps;
export function replayTradeCoherence(rows,{maxSeconds=86400}={}){
 if(!Array.isArray(rows)||rows.length>50000||!Number.isInteger(maxSeconds)||maxSeconds<300||maxSeconds>86400)throw Error("replay-bounds");
 if(!rows.length)return {samples:0,evaluable:0,coherent:0,unknown:0,coherentFractionOfEvaluable:null,coverageFraction:null,scope:"trade-print-proxy"};
 let prior=-1;const points=rows.map(x=>{
  if(!Number.isSafeInteger(x.time)||x.time<prior||typeof x.price!=="string"||!/^[1-9][0-9]{0,23}$/.test(x.price))throw Error("replay-invalid-trade");
  prior=x.time;return {time:x.time,price:BigInt(x.price)};
 });
 const end=Math.floor(points.at(-1).time/5)*5,from=Math.max(Math.ceil(points[0].time/5)*5,end-maxSeconds+5);
 let index=0,last=null,window=[],samples=0,evaluable=0,coherent=0,unknown=0;
 for(let time=from;time<=end;time+=5){
  while(index<points.length&&points[index].time<=time)last=points[index++];
  samples++;
  // Only use a fresh trade observed in the preceding five seconds.
  if(!last||time-last.time>=5){window=[];unknown++;continue;}
  window.push(last.price);if(window.length>61)window.shift();
  if(window.length<61){unknown++;continue;}
  const history=window.slice(0,60),fast=history.slice(-6).reduce((a,x)=>a+x,0n)/6n,slow=history.reduce((a,x)=>a+x,0n)/60n;
  evaluable++;if(within(window[60],fast,25n)&&within(fast,slow,40n))coherent++;
 }
 return {from,end,trades:rows.length,samples,evaluable,coherent,unknown,coherentFractionOfEvaluable:evaluable?coherent/evaluable:null,coverageFraction:samples?evaluable/samples:null,scope:"trade-print-proxy",actualOracleAvailabilityProven:false,sourceIntegrityProven:false,executionAuthorized:false};
}
