import test from "node:test";
import assert from "node:assert/strict";
import {planV4SingleMarket,v4CumulativeCap} from "./v4-pilot-budget.mjs";
const args={attempts:3699,fees:36990000,oracleBalance:2114565000,keeperBalance:1020000000,budget:{active:true,open:true,remaining:9464225}};
test("old ceiling remains default and fails minimum",()=>{assert.equal(v4CumulativeCap({}),4000);assert.equal(planV4SingleMarket(args).minimumFeasible,false)});
test("explicit scoped successor keeps historical count",()=>{const cap=v4CumulativeCap({pilotMint:"pilot",pilotCumulativeCap:12000});const p=planV4SingleMarket({...args,cumulativeCap:cap});assert.equal(p.availableWrites,8301);assert.equal(p.durationSeconds,2700);assert.equal(p.targetFeasible,true)});
test("reject unscoped or arbitrary expansion and inaccurate history",()=>{assert.throws(()=>v4CumulativeCap({pilotCumulativeCap:12000}));assert.throws(()=>v4CumulativeCap({pilotMint:"pilot",pilotCumulativeCap:999999}));assert.throws(()=>planV4SingleMarket({...args,fees:0,cumulativeCap:12000}));assert.throws(()=>planV4SingleMarket({...args,cumulativeCap:999999}))});
