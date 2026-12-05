import test from "node:test";
import assert from "node:assert/strict";
import {validateOracleBlock,validateOracleFee,OracleQuoteUnavailable} from "../../services/hybrid/oracle-fee.mjs";
import {oracleRetryDecision} from "../../services/hybrid/oracle-transient.mjs";
const fee=(slot,value)=>({context:{slot},value});
const block=slot=>({context:{slot},value:{blockhash:"11111111111111111111111111111111",lastValidBlockHeight:200}});
test("valid fee and blockhash require monotonic context",()=>{
 assert.equal(validateOracleFee(fee(100,5000),100,10000),5000);
 assert.equal(validateOracleFee(fee(101,10000),100,10000),10000);
 assert.deepEqual(validateOracleBlock(block(100),100),block(100));
});
test("null quote or behind-context block/fee permits bounded unsigned retry",()=>{
 for(const read of [()=>validateOracleFee(fee(100,null),100,10000),()=>validateOracleFee(fee(99,5000),100,10000),()=>validateOracleBlock(block(99),100)]){
  let error;try{read();assert.fail("expected retry");}catch(e){error=e;}
  assert.ok(error instanceof OracleQuoteUnavailable);
  const base={error,pendingCount:0,consecutive:0,total:0};
  assert.equal(oracleRetryDecision(base).retry,true);
  for(const change of [{pendingCount:1},{consecutive:8},{total:40}])assert.equal(oracleRetryDecision({...base,...change}).retry,false);
 }
});
test("excessive, zero, malformed and negative fee fail closed even at stale context",()=>{
 for(const read of [()=>validateOracleFee(fee(99,10001),100,10000),()=>validateOracleFee(fee(100,0),100,10000),()=>validateOracleFee(fee(100,-1),100,10000),()=>validateOracleFee(fee(100,"5000"),100,10000),()=>validateOracleFee({context:{slot:100}},100,10000),()=>validateOracleFee(fee(-1,null),100,10000),()=>validateOracleBlock({context:{slot:100},value:null},100)]){
  let error;try{read();assert.fail("expected rejection");}catch(e){error=e;}
  assert.equal(error.name,"AssertionError");assert.equal(oracleRetryDecision({error,pendingCount:0,consecutive:0,total:0}).retry,false);
 }
});
