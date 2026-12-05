import test from "node:test";
import assert from "node:assert/strict";
import {waitOracleReceipt} from "../../services/hybrid/oracle-receipt.mjs";
test("slow confirmation is accepted without any resend",async()=>{
 let t=0,reads=0;const waits=[];
 assert.equal(await waitOracleReceipt({read:async()=>++reads===18,sleep:async ms=>{t+=ms},now:()=>t,onWait:r=>waits.push(r)}),true);
 assert.equal(reads,18);assert.equal(t,17000);assert.equal(waits.length,2);
});
test("unresolved receipt returns false within bound",async()=>{
 let t=0,reads=0;
 assert.equal(await waitOracleReceipt({read:async()=>{reads++;return false},sleep:async ms=>{t+=ms},now:()=>t,timeoutMs:3000}),false);
 assert.equal(t,3000);assert.equal(reads,3);
});
test("retry only explicitly classified transient read errors; fail closed on invalid receipt",async()=>{
 let t=0,reads=0;const transient=Error("read unavailable");
 assert.equal(await waitOracleReceipt({read:async()=>{if(++reads===1)throw transient;return true},sleep:async ms=>{t+=ms},now:()=>t,retryable:e=>e===transient}),true);
 await assert.rejects(waitOracleReceipt({read:async()=>{throw Error("receipt mismatch")},sleep:async()=>{},retryable:e=>e===transient}),/receipt mismatch/);
});
test("poll count remains bounded even with a stalled clock",async()=>{
 let reads=0;
 assert.equal(await waitOracleReceipt({read:async()=>{reads++;return false},sleep:async()=>{},now:()=>0,timeoutMs:3000}),false);
 assert.equal(reads,4);
});
