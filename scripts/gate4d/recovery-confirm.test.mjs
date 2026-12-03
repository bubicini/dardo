import test from "node:test";
import assert from "node:assert/strict";
import { confirmRecoveryPrice } from "./recovery-confirm.mjs";

function harness(overrides={}) {
  let time=0, sends=0;
  const args={signature:"same",lastValidBlockHeight:100,now:()=>time,
    sleep:async ms=>{time+=ms},resendUntil:8000,maxMs:12000,
    readStatus:async()=>null,readHeight:async()=>90,
    broadcast:async()=>{sends++;return "same"},...overrides};
  return {args,get sends(){return sends},get time(){return time}};
}
test("confirmed receipt stops rebroadcast",async()=>{
  const h=harness();h.args.readStatus=async()=>h.sends>=1?{confirmationStatus:"confirmed",slot:42,err:null}:null;
  assert.deepEqual(await confirmRecoveryPrice(h.args),{kind:"confirmed",slot:42,signature:"same"});
  assert.equal(h.sends,1);
});
test("ambiguous send can reconcile the original signature",async()=>{
  let sends=0;const h=harness({broadcast:async()=>{sends++;throw Error("transport")}});
  h.args.readStatus=async()=>sends?{confirmationStatus:"finalized",slot:43,err:null}:null;
  assert.equal((await confirmRecoveryPrice(h.args)).slot,43);assert.equal(sends,1);
});
test("absence requires finalized expiry and second status lookup",async()=>{
  let reads=0;const h=harness({readStatus:async()=>{reads++;return null}});
  h.args.readHeight=async()=>h.time>=4000?101:90;
  assert.deepEqual(await confirmRecoveryPrice(h.args),{kind:"expired",signature:"same"});
  assert.equal(h.sends,3);assert.ok(reads>=2);
});
test("late confirmed status at expiry wins",async()=>{
  let reads=0;const h=harness({readHeight:async()=>101,readStatus:async()=>++reads===1?null:{confirmationStatus:"finalized",slot:44,err:null}});
  assert.equal((await confirmRecoveryPrice(h.args)).slot,44);assert.equal(h.sends,0);
});
test("processed transaction remains unresolved rather than replaced",async()=>{
  const h=harness({readHeight:async()=>101,readStatus:async()=>({confirmationStatus:"processed",slot:45,err:null})});
  await assert.rejects(confirmRecoveryPrice(h.args),/unresolved/);assert.equal(h.sends,0);
});
test("confirmed rejection stops",async()=>{
  const h=harness({readStatus:async()=>({confirmationStatus:"confirmed",slot:45,err:{InstructionError:[0,"Custom"]}})});
  await assert.rejects(confirmRecoveryPrice(h.args),/rejected/);assert.equal(h.sends,0);
});
test("wrong RPC signature stops",async()=>{
  const h=harness({broadcast:async()=>"different"});
  await assert.rejects(confirmRecoveryPrice(h.args),/Unexpected/);
});
test("read outage stops bounded without broadcasting",async()=>{
  const h=harness({readStatus:async()=>{throw Error("RPC")}});
  await assert.rejects(confirmRecoveryPrice(h.args),/unresolved/);assert.equal(h.sends,0);
});
