import test from "node:test";
import assert from "node:assert/strict";
import {boundedNativeRefreshGovernor as bound,refreshNativeMarkets as refresh,nativeWorkerExecutionMints,assertNativeRefreshScope} from "./native-pilot-refresh.mjs";
const mints=["2".repeat(32),"3".repeat(32),"4".repeat(32)];
test("bounded low-priority budget respects shared governor and time",()=>{let now=0;const calls=[];const b=bound({take:(...a)=>{calls.push(a);return a[0]==="deny"?"rate_budget":null}},{allowed:m=>m!=="sendTransaction",clock:()=>now,maxCalls:2,maxMillis:100});assert.equal(b.take("sendTransaction",[]),"credit_budget");assert.equal(b.take("deny",[]),"rate_budget");assert.equal(b.remaining(),2);assert.equal(b.take("getTransaction",[]),null);assert.equal(b.take("getBlock",[]),null);assert.equal(b.take("getBlock",[]),"credit_budget");assert.deepEqual(calls.map(x=>x.slice(2)),[[4,8],[4,8],[4,8]]);const b2=bound({take:()=>null},{allowed:()=>true,clock:()=>now,maxMillis:100});now=100;assert.equal(b2.take("getBlock",[]),"credit_budget")});
test("one live page then one historical page per known market; no false full coverage",async()=>{const calls=[];const source={sync:async m=>{calls.push(["sync",m]);return {caughtUp:m===mints[0]}},backfill:async m=>{calls.push(["backfill",m]);return {events:2}}};const store={market:m=>m!==mints[2],snapshot:()=>({candles:[1],coverage:{gap:true,partialCandidate:true}})};const r=await refresh({source,store,mints,budget:{open:()=>true,remaining:()=>100,report:()=>({calls:0})}});assert.deepEqual(calls,[["sync",mints[0]],["backfill",mints[0]],["sync",mints[1]]]);assert.equal(r.rows[2].reason,"market-not-indexed");assert.equal(r.rows[0].coverage.gap,true);assert.equal(r.executionAuthorized,false)});
test("failed page and exhausted budget never trigger a historical retry",async()=>{let calls=0;const r=await refresh({source:{sync:async()=>{calls++;throw Error("rate_budget")},backfill:async()=>{throw Error("unexpected")}},store:{market:()=>true,snapshot:()=>null},mints,budget:{open:()=>calls===0,remaining:()=>100,report:()=>({calls})}});assert.equal(calls,1);assert.equal(r.rows[0].reason,"rate_budget");assert.equal(r.rows[1].reason,"maintenance-budget");await assert.rejects(refresh({mints:[mints[0],mints[0],mints[2]]}))});

test("SDK implicit default is preserved for normal workers but absent in locked maintenance",()=>{
 const sdk=value=>["default",...(value?[value]:[])];
 assert.deepEqual(nativeWorkerExecutionMints("serve",undefined,sdk),["default"]);
 assert.deepEqual(nativeWorkerExecutionMints("native-refresh",undefined,sdk),[]);
 assert.throws(()=>nativeWorkerExecutionMints("native-refresh","explicit",sdk),/native-refresh-execution-configured/);
 const env={DARDO_V4_READONLY_DATA:"1",DARDO_NATIVE_REFRESH_LOCKED:"1"};
 const input={env,partialCandidate:true,browseSeeds:mints,configured:new Set(),governor:{take(){}}};
 assert.doesNotThrow(()=>assertNativeRefreshScope(input));
 assert.throws(()=>assertNativeRefreshScope({...input,configured:new Set(sdk())}),/native-refresh-execution-configured/);
 assert.throws(()=>assertNativeRefreshScope({...input,env:{...env,DARDO_NATIVE_REFRESH_LOCKED:"0"}}),/native-refresh-lock-required/);
 assert.throws(()=>assertNativeRefreshScope({...input,env:{...env,DARDO_HYBRID_EXECUTION:"1"}}),/invalid-native-refresh-scope/);
 assert.throws(()=>assertNativeRefreshScope({...input,governor:null}),/native-refresh-budget-unconfigured/);
 assert.throws(()=>assertNativeRefreshScope({...input,browseSeeds:[mints[0],mints[0],mints[2]]}),/native-refresh-mint-scope/);
});
