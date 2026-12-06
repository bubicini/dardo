import assert from "node:assert/strict";
import {test} from "node:test";
import {replayTradeCoherence} from "../../services/market-data/release-coherence.mjs";
const rows=Array.from({length:73},(_,i)=>({time:1000+i*5,price:"1000000"}));
test("continuous fresh prints: 300s warmup then coherent",()=>{
 const r=replayTradeCoherence(rows);assert.equal(r.samples,73);assert.equal(r.evaluable,13);assert.equal(r.coherent,13);assert.equal(r.unknown,60);assert.equal(r.actualOracleAvailabilityProven,false);
});
test("gap resets 300s history, no stale price carry",()=>{
 const r=replayTradeCoherence(rows.filter((_,i)=>i!==30));assert.equal(r.evaluable,0);assert.equal(r.coherentFractionOfEvaluable,null);assert.equal(r.unknown,73);
});
test("spot divergence and order checks",()=>{
 const r=replayTradeCoherence(rows.map((x,i)=>i===60?{...x,price:"1006000"}:x));assert.ok(r.coherent<r.evaluable);
 assert.throws(()=>replayTradeCoherence([...rows].reverse()),/replay-invalid-trade/);
});
