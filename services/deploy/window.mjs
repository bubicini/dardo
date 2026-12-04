import { observe } from "../live/pumpswap.mjs";
import { pause } from "../live/runtime.mjs";

const ceilBps = (a,b) => ((a>b?a-b:b-a)*10000n+b-1n)/b;
export function assessWindow(history) {
  const end = history.at(-1);
  if (!end || end.timestamp-history[0].timestamp<300n) return null;
  let fast=0n, slow=0n, volatility=0n, minDepth=end.depth;
  for(let i=0;i<history.length-1;i++) {
    const a=history[i], b=history[i+1];
    const gap=b.timestamp-a.timestamp;
    if(gap<5n || gap>10n || b.sourceSlot<=a.sourceSlot) return null;
    if(b.timestamp<end.timestamp-300n) continue;
    const duration = start => b.timestamp>start ? b.timestamp-(a.timestamp>start?a.timestamp:start) : 0n;
    fast+=a.mark*duration(end.timestamp-30n);
    slow+=a.mark*duration(end.timestamp-300n);
    const change=ceilBps(b.mark,a.mark);
    if(change>volatility)volatility=change;
    if(a.depth<minDepth)minDepth=a.depth;
  }
  fast/=30n;slow/=300n;
  if(!fast || !slow) return null;
  return { samples:history.length, coverageSeconds:Number(end.timestamp-history[0].timestamp),
    volatilityBps:Number(volatility), spotFastBps:Number(ceilBps(end.mark,fast)),
    fastSlowBps:Number(ceilBps(fast,slow)), minDepthLamports:minDepth.toString(), slot:end.sourceSlot.toString() };
}

export async function observeWindow(reader, expected, { standardOnly = false, pollMs = 5100 } = {}) {
  let last;
  const history=[];
  const deadline=Date.now()+460_000;
  while(Date.now()<deadline) {
    const start=Date.now();
    let next;
    try { next=await observe(reader,expected,last ? Number(last.sourceSlot) : undefined, { standardOnly }); }
    catch { /* Retry within the bounded observation window. */ }
    if(next && (!last || next.sourceSlot>last.sourceSlot && next.timestamp-last.timestamp>=5n)) {
      if(last && next.timestamp-last.timestamp>10n) history.length=0;
      history.push(next);
      if(history.length>64)history.shift();
      last=next;
      const report=assessWindow(history);
      if(report) {
        if(report.volatilityBps>500 || report.spotFastBps>100 || report.fastSlowBps>200
            || BigInt(report.minDepthLamports)<10_000_000_000n) {
          throw new Error("Observation window fails the 5x or ACTIVE preflight thresholds");
        }
        return report;
      }
    }
    await pause(Math.max(500,pollMs-(Date.now()-start)));
  }
  throw new Error("Continuous five minute market coverage was not available");
}
