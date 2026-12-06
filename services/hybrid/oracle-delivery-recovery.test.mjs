import test from "node:test";
import assert from "node:assert/strict";
import {createOracleDeliveryRecovery} from "./oracle-delivery-recovery.mjs";
function fixture(){let time=100000,armed=true;const calls=[];const r=createOracleDeliveryRecovery({now:()=>time,assertArmed:()=>armed,sendExact:async(...a)=>{calls.push(a);throw Error("lost response")}});const wire=new Uint8Array(100).fill(7);r.remember({signature:"sig",wire,context:10,height:50,sourceTimestamp:100});const retry=(x={})=>r.retry({signature:"sig",context:10,height:40,signal:new AbortController().signal,...x});return {r,calls,wire,retry,advance:n=>time+=n,disarm:()=>armed=false};}
test("lost send response recovers the identical packet at most twice",async()=>{const f=fixture();f.advance(400);assert.equal(await f.retry(),true);f.advance(400);assert.equal(await f.retry(),true);f.advance(400);assert.equal(await f.retry(),false);assert.equal(f.calls.length,2);for(const [wire,opts,,sig] of f.calls){assert.deepEqual(wire,f.wire);assert.equal(sig,"sig");assert.equal(opts.maxRetries,2);assert.equal(opts.minContextSlot,10);}});
test("no resend with stale context, expired height, or old observation",async()=>{const f=fixture();f.advance(400);assert.equal(await f.retry({context:9}),false);assert.equal(await f.retry({height:51}),false);assert.equal(f.calls.length,0);const g=fixture();g.advance(8001);assert.equal(await g.retry(),false);assert.equal(g.calls.length,0);});
test("confirmed or processed signature is forgotten; no restart recovery",async()=>{const f=fixture();f.advance(400);f.r.forget("sig");assert.equal(await f.retry(),false);assert.equal(f.calls.length,0);});
test("disarm and cancellation fail closed",async()=>{const f=fixture();f.advance(400);f.disarm();await assert.rejects(f.retry());await assert.rejects(f.retry({signal:AbortSignal.abort()}));assert.equal(f.calls.length,0);});
test("virtual 300-second feed survives a lost packet near warmup completion",async()=>{
 let time=1000000;const feed=[],intents=new Set(),delivered=new Set();
 const accept=(sig,wire)=>{if(delivered.has(sig))return;delivered.add(sig);feed.push(Buffer.from(wire).readUInt32LE(0));};
 const recovery=createOracleDeliveryRecovery({now:()=>time,assertArmed:()=>true,sendExact:async(w,_o,_s,sig)=>accept(sig,w)});
 for(let i=0;i<=60;i++){
  time=1000000+i*5000;const timestamp=time/1000,signature="sample-"+i,wire=Buffer.alloc(100);wire.writeUInt32LE(timestamp);
  intents.add(signature);recovery.remember({signature,wire,context:i+1,height:i+100,sourceTimestamp:timestamp});
  if(i===53){time+=400;assert.equal(await recovery.retry({signature,context:i+1,height:i+1,signal:new AbortController().signal}),true);}
  else accept(signature,wire);
  recovery.forget(signature);
 }
 assert.equal(intents.size,61);assert.equal(delivered.size,61);assert.equal(feed.at(-1)-feed[0],300);
 assert.ok(feed.slice(1).every((value,i)=>value-feed[i]===5));
});
