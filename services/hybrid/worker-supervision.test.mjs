import test from 'node:test';
import assert from 'node:assert/strict';
import {runWorkerPair,waitWorker,keeperOpeningSnapshotAllowed,keeperReadinessRows} from './worker-supervision.mjs';
test('fatal worker disarms peer and drains it before journal cleanup',async()=>{
 const controller=new AbortController(),events=[];
 const pair=runWorkerPair({controller,runOracle:async()=>{throw Error('oracle-fatal');},runKeeper:async()=>{await waitWorker(60000,controller.signal);events.push('peer-drained');},clearOracle:()=>events.push('oracle-false'),clearKeeper:()=>events.push('keeper-false')});
 await assert.rejects(pair,/oracle-fatal/);events.push('close-journals');
 assert.equal(controller.signal.aborted,true);assert.ok(events.includes('oracle-false')&&events.includes('keeper-false'));assert.ok(events.indexOf('peer-drained')<events.indexOf('close-journals'));
});
test('one failed health invalidation still attempts the other and drains both loops',async()=>{
 const controller=new AbortController(),events=[];
 await assert.rejects(runWorkerPair({controller,runOracle:async()=>{},runKeeper:async()=>{await waitWorker(60000,controller.signal);events.push('drained');},clearOracle:()=>{throw Error('disk-failure');},clearKeeper:()=>events.push('keeper-false')}),/disk-failure/);
 assert.deepEqual(new Set(events),new Set(['drained','keeper-false']));assert.equal(controller.signal.aborted,true);
});
test('normal lease exit aborts remaining wait and clears both health records once',async()=>{
 const controller=new AbortController(),events=[];
 await runWorkerPair({controller,runOracle:async()=>{},runKeeper:async()=>{assert.equal(await waitWorker(60000,controller.signal),false);},clearOracle:()=>events.push('oracle'),clearKeeper:()=>events.push('keeper')});
 assert.deepEqual(events,['oracle','keeper']);assert.equal(await waitWorker(1000,controller.signal),false);
});
test('healthy sleep finishes; invalid delay fails',async()=>{
 const controller=new AbortController();assert.equal(await waitWorker(1,controller.signal),true);await assert.rejects(waitWorker(-1,controller.signal),/Invalid worker delay/);
});
const baseline={now:1000,deadline:181001,journal:{pending:null,budgetLamports:100000,reserved:60000},openingBudgetReady:true,aborted:false};
test('readiness-only reads stop at opening fence, pending receipt, exhausted budget or abort',()=>{
 assert.equal(keeperOpeningSnapshotAllowed(baseline),true);
 for(const change of [{deadline:181000},{openingBudgetReady:false},{aborted:true},{journal:{...baseline.journal,pending:{signature:'pending'}}},{journal:{...baseline.journal,reserved:60001}}])assert.equal(keeperOpeningSnapshotAllowed({...baseline,...change}),false);
});
test('cached keeper health requires same evidence, freshness and open gate',()=>{
 const empty=[{mint:'a',evidenceHash:'proof-a',ready:false},{mint:'b',evidenceHash:'proof-b',ready:false}],health=new Map([['a',{at:1000,evidenceHash:'proof-a',ready:true}],['b',{at:1000,evidenceHash:'wrong',ready:true}]]);
 assert.deepEqual(keeperReadinessRows(empty,health,13000,true).map(x=>x.ready),[true,false]);
 for(const [now,allowed] of [[13001,true],[999,true],[1000,false]])assert.deepEqual(keeperReadinessRows(empty,health,now,allowed).map(x=>x.ready),[false,false]);
});
test('external abort clears readiness before in-flight work drains',async()=>{
 const controller=new AbortController(),events=[];let release;
 const blocked=new Promise(resolve=>{release=resolve;});
 const pair=runWorkerPair({controller,runOracle:async()=>{await blocked;events.push('oracle-drained');},runKeeper:async()=>{await blocked;events.push('keeper-drained');},clearOracle:()=>events.push('oracle-false'),clearKeeper:()=>events.push('keeper-false')});
 controller.abort();await Promise.resolve();assert.deepEqual(events,['oracle-false','keeper-false']);release();await pair;
 assert.deepEqual(events,['oracle-false','keeper-false','oracle-drained','keeper-drained']);
});
