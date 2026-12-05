import test from "node:test";
import assert from "node:assert/strict";
import {observedMoves} from "../../services/hybrid/risk-v2-observed-moves.mjs";
test("v2 replay does not invent windows and uses exact integer ranges",()=>{
 const r=observedMoves([{time:1,price:"10000"},{time:2,price:"10047"},{time:31,price:"10000"},{time:90,price:"10000"},{time:91,price:"11000"}],30);
 assert.equal(r.observedWindows,3);assert.equal(r.multiTradeWindows,2);assert.equal(r.singleTradeWindows,1);
 assert.equal(r.rangeBps.p50,"47");assert.equal(r.rangeBps.max,"1000");assert.equal(r.exceeding["25"],2);assert.equal(r.exceeding["47"],1);
 assert.equal(r.complete,false);assert.equal(r.executionAuthorized,false);
});
test("v2 replay rejects unordered or invalid input",()=>{
 assert.throws(()=>observedMoves([{time:4,price:"1"},{time:2,price:"2"}],30));
 assert.throws(()=>observedMoves([{time:1,price:"0"}],30));
});
