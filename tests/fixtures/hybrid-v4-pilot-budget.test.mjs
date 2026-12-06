import test from "node:test";
import assert from "node:assert/strict";
import {planV4SingleMarket,v4CatalogGovernor} from "../../services/market-data/v4-pilot-budget.mjs";
const baseline={attempts:3431,fees:34310000,oracleBalance:115890000,keeperBalance:20000000,budget:{active:true,open:false,remaining:9492529}};
test("569 remaining writes cover 45 minute one-market plan, but forecast remains closed",()=>{
 const p=planV4SingleMarket(baseline);assert.equal(p.availableWrites,569);assert.equal(p.durationSeconds,2700);assert.equal(p.openingCutoffSeconds,2520);assert.equal(p.targetFeasible,true);assert.equal(p.creditGate,false);assert.equal(p.executionAuthorized,false);
});
test("wallet floor, cumulative cap, keeper balance and credit gate remain independent",()=>{
 const p=planV4SingleMarket({...baseline,attempts:3999,fees:39990000,oracleBalance:20110000,keeperBalance:11999999,budget:{active:true,open:true,remaining:109999}});assert.equal(p.availableWrites,1);assert.equal(p.durationSeconds,0);assert.equal(p.minimumFeasible,false);assert.equal(p.creditGate,false);
 assert.equal(planV4SingleMarket({...baseline,budget:{active:true,open:true,remaining:110000}}).creditGate,true);
 assert.throws(()=>planV4SingleMarket({...baseline,fees:0}),/Invalid pilot/);
});
test("execution catalog obeys forecast priority and lower shared rate cap",()=>{
 const calls=[];const governor={take(...a){calls.push(a);return a[2]>=3?"credit_budget":null;}};
 assert.equal(v4CatalogGovernor(governor,{execution:true}).take("getAccountInfo",[],1),"credit_budget");
 assert.equal(v4CatalogGovernor(governor).take("getAccountInfo",[],1),null);
 assert.deepEqual(calls,[["getAccountInfo",[],3,12],["getAccountInfo",[],2,32]]);
});
