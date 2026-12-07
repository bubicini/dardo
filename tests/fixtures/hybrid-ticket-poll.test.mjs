import test from "node:test";
import assert from "node:assert/strict";
import { hybridPollPlan } from "../../apps/web/app/r07/hybrid-ticket-poll.mjs";
const baseline={visible:true,inFlight:false,actionInFlight:false,unresolved:false,force:false,now:30000,inventoryAt:20000};
const plan=overrides=>hybridPollPlan({...baseline,...overrides});
test("healthy inventory keeps 15s cadence",()=>{
  assert.deepEqual(plan({}),{kind:"wait",delayMs:5000});
  assert.deepEqual(plan({now:34500}),{kind:"wait",delayMs:1000});
  assert.deepEqual(plan({now:35000}),{kind:"read"});
});
test("hidden or already running does not read",()=>{
  assert.deepEqual(plan({visible:false,force:true,unresolved:true}),{kind:"idle"});
  assert.deepEqual(plan({inFlight:true,force:true,unresolved:true}),{kind:"idle"});
});
test("active action retains bounded retry instead of losing the poll",()=>{
  assert.deepEqual(plan({actionInFlight:true,force:true}),{kind:"wait",delayMs:1000});
  assert.deepEqual(plan({actionInFlight:true,unresolved:true}),{kind:"wait",delayMs:3000});
});
test("unresolved receipt and explicit wake bypass the inventory cache",()=>{
  assert.deepEqual(plan({unresolved:true}),{kind:"read"});
  assert.deepEqual(plan({force:true}),{kind:"read"});
});
test("missing or future timestamp cannot suppress refresh",()=>{
  assert.deepEqual(plan({inventoryAt:0}),{kind:"read"});
  assert.deepEqual(plan({inventoryAt:31000}),{kind:"read"});
});
