import test from 'node:test';
import assert from 'node:assert/strict';
import {nextScopedOracleDelay,oracleSendOutcome,observationCadence} from './v4-cadence.mjs';
const delay=(outcome,elapsed=500)=>nextScopedOracleDelay(elapsed,[{state:'submitted',sendOutcome:outcome}]);
test('successful and legacy submitted cadence remains 5.5s start to start',()=>{
 assert.equal(delay('rpc-returned'),5000);assert.equal(delay(undefined),5000);assert.equal(delay('rpc-returned',6000),750);
});
test('uncertain delivery uses existing 1.5s recovery cadence and 750ms floor',()=>{
 for(const outcome of ['timeout-or-abort','submission-unknown']){assert.equal(delay(outcome),1000);assert.equal(delay(outcome,3000),750);}
 assert.equal(nextScopedOracleDelay(500,[{state:'pending'}]),1000);
});
test('rate and credit denial do not trigger the additional accelerated recovery path',()=>{
 for(const outcome of ['rate-limited','credit-limited','preflight-rejected'])assert.equal(delay(outcome),5000);
 assert.equal(oracleSendOutcome(Error('rate_budget')),'rate-limited');assert.equal(oracleSendOutcome(Error('credit_budget')),'credit-limited');
});
test('source timestamps still enforce minimum cadence; scheduling cannot authorize a sample',()=>{
 const state={now:104n,createdAt:1n,feed:{latest:{timestamp:100n,sequence:2n},sourceSlot:1n}};
 assert.equal(observationCadence({timestamp:104,sourceSlot:2},state).reason,'minimum-cadence');
 assert.throws(()=>nextScopedOracleDelay(-1,[]),/Invalid oracle timing/);
});
