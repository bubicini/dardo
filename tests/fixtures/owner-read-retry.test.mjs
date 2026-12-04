import test from "node:test";
import assert from "node:assert/strict";
import {retryOwnerSnapshot} from "../../apps/web/app/r07/live/owner-read-retry.ts";
test("a single transient read does not abort close review",async()=>{
 let attempts=0,retries=0;const delays=[];
 const value=await retryOwnerSnapshot({read:async()=>{if(++attempts===1)throw Error("transient");return 42;},validate:()=>{},retryable:e=>e.message==="transient",onRetry:()=>retries++,delay:async ms=>delays.push(ms)});
 assert.equal(value,42);assert.equal(attempts,2);assert.equal(retries,1);assert.deepEqual(delays,[350]);
});
test("permanent outage bounded, permanent errors never retried",async()=>{
 let attempts=0;
 const options={read:async()=>{attempts++;throw Error("failure");},validate:()=>{},retryable:()=>true,onRetry:()=>{},delay:async()=>{}};
 await assert.rejects(retryOwnerSnapshot(options),/failure/);assert.equal(attempts,3);
 attempts=0;await assert.rejects(retryOwnerSnapshot({...options,retryable:()=>false}),/failure/);assert.equal(attempts,1);
});
test("wallet change during delay or successful read fails closed",async()=>{
 let valid=true,attempts=0;
 const validate=()=>{if(!valid)throw Error("wallet changed");};
 await assert.rejects(retryOwnerSnapshot({read:async()=>{attempts++;throw Error("transient");},validate,retryable:()=>true,onRetry:()=>{},delay:async()=>{valid=false;}}),/wallet changed/);
 assert.equal(attempts,1);
 valid=true;
 await assert.rejects(retryOwnerSnapshot({read:async()=>{valid=false;return 42;},validate,retryable:()=>true,onRetry:()=>{throw Error("unexpected retry");}}),/wallet changed/);
});
