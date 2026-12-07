// Scheduling and diagnostics only: never authorizes or modifies a price sample.
export function observationCadence(row,state){
 const time=BigInt(row.timestamp),slot=BigInt(row.sourceSlot),prior=BigInt(state.feed.latest.timestamp.toString()),seq=BigInt(state.feed.latest.sequence.toString());
 const gap=seq>0n?time-prior:null;
 const reason=time<state.createdAt?"before-source-creation":time>state.now?"ahead-of-devnet-clock":state.now-time>15n?"devnet-clock-stale":slot<=BigInt(state.feed.sourceSlot.toString())?"source-slot-not-advanced":gap!==null&&gap<5n?"minimum-cadence":null;
 return {reason,sourceTimestamp:row.timestamp,sourceSlot:row.sourceSlot,devnetTimestamp:String(state.now),previousTimestamp:String(prior),gapSeconds:gap===null?null:String(gap)};
}
export function oracleSendOutcome(error){
 if(!error)return "rpc-returned";
 // Never expose arbitrary provider errors (which may contain credentials).
 const msg=String(error?.message??"");
 if(/rate_budget|429|rate limit/i.test(msg))return "rate-limited";
 if(/credit_budget/i.test(msg))return "credit-limited";
 if(/timeout|timed out|abort/i.test(msg))return "timeout-or-abort";
 if(/simulation|preflight/i.test(msg))return "preflight-rejected";
 return "submission-unknown";
}
export function nextScopedOracleDelay(elapsedMs,results){
 if(!Number.isFinite(elapsedMs)||elapsedMs<0)throw Error("Invalid oracle timing");
 // Read sooner after a skipped/pending tick; the publisher still enforces
 // five seconds between authentic source timestamps and the journal fence.
 const submitted=Array.isArray(results)&&results.length===1&&results[0].state==="submitted";
 // An ambiguous delivery uses the existing recovery cadence, not a new
 // signature or faster authenticated price cadence. Keep budget-denial pacing.
 const uncertain=submitted&&["timeout-or-abort","submission-unknown"].includes(results[0].sendOutcome);
 return Math.max(750,(submitted&&!uncertain?5500:1500)-elapsedMs);
}
