import test from 'node:test';
import assert from 'node:assert/strict';
import { awaitBatch, awaitExpiry, remainingGroup } from '../../services/deploy/upload-confirm.mjs';
function clock() { let t=0; return { now:()=>t, sleep:async ms=>{t+=ms;} }; }
const confirmed = { confirmationStatus:'confirmed', slot:42, err:null };
test('pending signatures can become confirmed', async()=>{
  let polls=0; const c=clock();
  const result=await awaitBatch({...c,count:2,lastValidBlockHeight:100,readHeight:async()=>90,readStatuses:async()=>++polls===1?[confirmed,null]:[confirmed,{...confirmed,slot:45}]});
  assert.deepEqual(result,{commitment:'confirmed',minContextSlot:45});
});
test('pending signatures wait until finalized height exceeds expiry', async()=>{
  let height=98; const c=clock();
  const result=await awaitBatch({...c,count:2,lastValidBlockHeight:100,readHeight:async()=>++height,readStatuses:async()=>[confirmed,null]});
  assert.deepEqual(result,{commitment:'finalized'}); assert.equal(height,101);
});
test('rejected transaction fails closed',async()=>{
  await assert.rejects(awaitBatch({...clock(),count:1,lastValidBlockHeight:100,readHeight:async()=>90,readStatuses:async()=>[{err:{InstructionError:[0,'InvalidArgument']}}]}),/rejected/);
});
test('timeout is not expiration',async()=>{
  await assert.rejects(awaitBatch({...clock(),count:1,lastValidBlockHeight:100,readHeight:async()=>99,readStatuses:async()=>[null],maxMs:6000}),/unresolved/);
});
test('initial expiry barrier uses strict greater than',async()=>{
  let height=98; await awaitExpiry({...clock(),lastValidBlockHeight:100,readHeight:async()=>++height}); assert.equal(height,101);
});
test('initial expiry barrier fails if chain does not advance',async()=>{
  await assert.rejects(awaitExpiry({...clock(),lastValidBlockHeight:100,readHeight:async()=>100,maxMs:6000}),/unresolved/);
});
test('retry only missing byte ranges',()=>{
  const group=[{offset:0,bytes:Buffer.from([1,2])},{offset:2,bytes:Buffer.from([3,4])}];
  assert.deepEqual(remainingGroup(group,Buffer.from([1,2,0,0])),[group[1]]);
  assert.deepEqual(remainingGroup(group,Buffer.from([1,2,3,4])),[]);
});
