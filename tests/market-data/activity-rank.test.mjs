import test from "node:test";
import assert from "node:assert/strict";
import {activitySample,rankActivity} from "../../services/market-data/activity-rank.mjs";
const e={signature:"test",outer:1,inner:2,time:1000,quote:"9007199254740993",amountProof:"spl-cpi"};
test("recent sample is exact, deduplicated, excludes unsupported and burn events",()=>{
 const sample=activitySample("A",[e,e,{...e,inner:3,quote:"3"},{...e,inner:4,kind:"boost-buy-burn"},
  {...e,inner:5,amountProof:undefined},{...e,inner:6,time:999},{...e,inner:7,time:1101}],
  {from:1000,through:1100,checked:4,excluded:1});
 assert.equal(sample.observedQuote,"9007199254740996");
 assert.equal(sample.swaps,2);assert.equal(sample.last,1000);
 assert.equal(sample.coverage,"sample-only");assert.equal(sample.executionAuthorized,false);
});
test("ranking uses exact integers and deterministic ties",()=>{
 const rows=[{mint:"B",observedQuote:"9007199254740992",swaps:9},{mint:"C",observedQuote:"9007199254740993",swaps:1},
  {mint:"A",observedQuote:"9007199254740992",swaps:9}];
 assert.deepEqual(rankActivity(rows).map(r=>r.mint),["C","A","B"]);
 assert.equal(rows[0].mint,"B");
});
test("invalid coverage inputs cannot become ranked evidence",()=>{
 assert.throws(()=>activitySample("A",[],{from:1100,through:1000,checked:0,excluded:0}),/invalid-activity-window/);
 assert.throws(()=>activitySample("A",[],{from:1000,through:1100,checked:0,excluded:1}),/invalid-activity-window/);
});
