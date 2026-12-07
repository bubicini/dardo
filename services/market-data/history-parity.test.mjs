import test from 'node:test';
import assert from 'node:assert/strict';
import { groupedHistoryParams, compareHistoryRuns } from './history-parity.mjs';
const range={pool:'A'.repeat(32),fromSlot:100,toSlot:200};
const signature='B'.repeat(64),failed='C'.repeat(64);
const receipt={slot:110,blockTime:1000,version:'legacy',transaction:{signatures:[signature],message:{instructions:[]}},meta:{err:null,innerInstructions:[],fee:5000}};
const reference={range,complete:true,rows:[{signature,slot:110,order:1,err:null,blockTime:1000,receipt},{signature:failed,slot:110,order:2,err:{InstructionError:[0,'Custom']},blockTime:1000}],events:[{signature,amount:'100'}],audit:[{signature,state:'indexed'},{signature:failed,state:'failed-tx'}],candles:[{time:900,open:'100',close:'100'}]};
const copy=()=>structuredClone(reference);
test('fixed finalized pool window, no success filter, bounded full JSON parameters',()=>{
  const [pool,options]=groupedHistoryParams(range,'110:2');
  assert.equal(pool,range.pool);assert.equal(options.commitment,'finalized');assert.equal(options.minContextSlot,200);
  assert.deepEqual(options.filters,{status:'any',tokenAccounts:'none',slot:{gte:100,lte:200}});
  assert.equal(options.limit,100);assert.equal(options.maxSupportedTransactionVersion,1);assert.equal(options.encoding,'json');
  assert.throws(()=>groupedHistoryParams(range,'bad'));assert.throws(()=>groupedHistoryParams(range,null,101));
});
test('exact raw receipts, canonical order and native output match independently of return row order',()=>{
  const candidate=copy();candidate.rows.reverse();
  assert.deepEqual(compareHistoryRuns(range,reference,candidate),{equal:true,differences:[],referenceRows:2,candidateRows:2,executionAuthorized:false});
});
test('missing failed transaction or changed block position cannot pass',()=>{
  const candidate=copy();candidate.rows.pop();assert.deepEqual(compareHistoryRuns(range,reference,candidate).differences,['rows']);
  const order=copy();order.rows[0].order=0;assert.equal(compareHistoryRuns(range,reference,order).equal,false);
});
test('changed raw CPI, event amount, audit or candle cannot pass',()=>{
  const candidate=copy();candidate.rows[0].receipt.meta.innerInstructions.push({index:0,instructions:[]});candidate.events[0].amount='101';candidate.audit[0].state='excluded';candidate.candles[0].close='101';
  assert.deepEqual(compareHistoryRuns(range,reference,candidate).differences,['rows','events','audit','candles']);
});
test('reject incomplete, empty, duplicate, out-of-range and missing receipt evidence',()=>{
  for(const mutate of [c=>{c.complete=false;},c=>{c.rows=[];},c=>{c.rows.push(c.rows[0]);},c=>{c.rows[0].slot=99;},c=>{c.rows[0].receipt=null;},c=>{c.rows[1].order=1;}]){
    const candidate=copy();mutate(candidate);assert.throws(()=>compareHistoryRuns(range,reference,candidate));
  }
});
