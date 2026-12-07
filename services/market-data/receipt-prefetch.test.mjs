import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptPrefetch } from './receipt-prefetch.mjs';
const rows = Array.from({length:12}, (_,i)=>({signature:String(i),slot:100-i,err:i===3?{}:null}));
async function collect(iterator) { const result=[]; for await (const pair of iterator) result.push(pair); return result; }
test('parallel and serial produce identical ordered receipts; skip failed tx', async()=>{
  const calls=[];
  const read=async row=>{calls.push(row.signature);return {slot:row.slot,signature:row.signature};};
  const serial=await collect(receiptPrefetch(rows,read,1));
  const parallel=await collect(receiptPrefetch(rows,read,4));
  assert.deepEqual(parallel,serial);
  assert.equal(calls.length,22);
  assert.ok(!calls.includes('3'));
});
test('at most four reads in flight even when they finish out of order', async()=>{
  let active=0,peak=0;
  const read=async row=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2+row.slot%4));active--;return row.signature;};
  const output=await collect(receiptPrefetch(rows,read,4));
  assert.equal(peak,4);
  assert.deepEqual(output.map(([r,v])=>v??r.signature),rows.map(r=>r.signature));
});
test('failure drains started reads, yields no failed batch, starts no later batch', async()=>{
  const calls=[], finished=[], yielded=[];
  const read=async row=>{calls.push(row.signature);await new Promise(r=>setTimeout(r,2));finished.push(row.signature);if(row.signature==='1')throw Error('missing-finalized-receipt');return row;};
  await assert.rejects(async()=>{for await(const row of receiptPrefetch(rows,read,4))yielded.push(row);},/missing-finalized-receipt/);
  assert.deepEqual(calls,['0','1','2']);assert.deepEqual(finished.sort(),calls);assert.deepEqual(yielded,[]);
});
test('consumer failure stops scheduling subsequent batches',async()=>{
  const calls=[];
  await assert.rejects(async()=>{for await(const pair of receiptPrefetch(rows,async row=>{calls.push(row.signature);return row;},4))throw Error('decoder failure');},/decoder failure/);
  assert.deepEqual(calls,['0','1','2']);
});
test('empty and all failed pages make no reads; invalid bounds reject',async()=>{
  const read=()=>{throw Error('unexpected read');};
  assert.deepEqual(await collect(receiptPrefetch([],read,4)),[]);
  assert.deepEqual(await collect(receiptPrefetch([rows[3]],read,4)),[[rows[3],null]]);
  await assert.rejects(collect(receiptPrefetch(rows,read,5)),/invalid-receipt-prefetch/);
  await assert.rejects(collect(receiptPrefetch([...rows,rows[0]],read,4)),/invalid-receipt-prefetch/);
});
