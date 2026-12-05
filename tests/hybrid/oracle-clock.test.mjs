import test from "node:test";
import assert from "node:assert/strict";
import {readCoherentOracleBatch} from "../../services/hybrid/oracle-clock.mjs";
const batch=(context,slot,now=1000n)=>({context:{slot:context},value:{slot:BigInt(slot),now}});
test("oracle rereads full batch on future or lagging clock, keeps context floor",async()=>{
 const rows=[batch(100,101),batch(102,60),batch(103,103)],floors=[],retry=[],waits=[];
 const r=await readCoherentOracleBatch({minimum:99,read:async floor=>{floors.push(floor);return rows.shift();},decodeClock:x=>x,sleep:async n=>waits.push(n),onRetry:x=>retry.push(x)});
 assert.equal(r.result.context.slot,103);assert.equal(r.now,1000n);
 assert.deepEqual(floors,[99,100,102]);assert.deepEqual(waits,[250,500]);assert.deepEqual(retry.map(x=>x.gap),["-1","42"]);
});
test("oracle rejects persistently incoherent clock with finite attempts",async()=>{
 let calls=0;await assert.rejects(readCoherentOracleBatch({minimum:100,read:async()=>{calls++;return batch(100,60);},decodeClock:x=>x,sleep:async()=>{},attempts:3}),/remained inconsistent/);assert.equal(calls,3);
});
test("oracle refuses regressed context or malformed clock without retry",async()=>{
 await assert.rejects(readCoherentOracleBatch({minimum:100,read:async()=>batch(99,99),decodeClock:x=>x,sleep:async()=>{throw Error("unexpected retry");}}),/Feed context/);
 await assert.rejects(readCoherentOracleBatch({minimum:100,read:async()=>batch(100,100),decodeClock:()=>{throw Error("Clock mismatch");},sleep:async()=>{throw Error("unexpected retry");}}),/Clock mismatch/);
});
