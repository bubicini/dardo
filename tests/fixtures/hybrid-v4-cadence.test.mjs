import test from "node:test";
import assert from "node:assert/strict";
import {observationCadence,oracleSendOutcome,nextScopedOracleDelay} from "../../services/hybrid/v4-cadence.mjs";
const state={createdAt:1n,now:106n,feed:{latest:{timestamp:100n,sequence:9n},sourceSlot:100n}};
test("cadence reasons distinguish clock, repeated slot, and minimum gap",()=>{
 const row={timestamp:105,sourceSlot:101};
 assert.equal(observationCadence(row,state).reason,null);
 assert.equal(observationCadence({...row,timestamp:107},state).reason,"ahead-of-devnet-clock");
 assert.equal(observationCadence({...row,timestamp:90},state).reason,"devnet-clock-stale");
 assert.equal(observationCadence({...row,sourceSlot:100},state).reason,"source-slot-not-advanced");
 assert.equal(observationCadence({...row,timestamp:104},state).reason,"minimum-cadence");
 assert.equal(observationCadence(row,state).gapSeconds,"5");
});
test("scoped schedule leaves slack inside ten second window",()=>{
 assert.equal(nextScopedOracleDelay(2000,[{state:"submitted"}]),3500);
 assert.equal(nextScopedOracleDelay(500,[{state:"cadence"}]),1000);
 assert.equal(nextScopedOracleDelay(2300,[{state:"pending"}]),750);
 assert.equal(nextScopedOracleDelay(6000,[{state:"submitted"}]),750);
 assert.throws(()=>nextScopedOracleDelay(-1,[]));
});
test("send diagnostics never emit arbitrary provider text",()=>{
 assert.equal(oracleSendOutcome(null),"rpc-returned");
 assert.equal(oracleSendOutcome(Error("rate_budget")),"rate-limited");
 assert.equal(oracleSendOutcome(Error("fetch failed https://example.invalid/?api-key=private")),"submission-unknown");
 assert.equal(oracleSendOutcome(Error("timeout")),"timeout-or-abort");
});
