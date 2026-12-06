import test from "node:test";
import assert from "node:assert/strict";
import {boundedNativeRefreshGovernor as bound,refreshNativeMarkets as refresh,nativeWorkerExecutionMints,assertNativeRefreshScope} from "./native-pilot-refresh.mjs";
const mints=["2".repeat(32),"3".repeat(32),"4".repeat(32)];
test("bounded low-priority budget respects shared governor and time",()=>{let now=0;const calls=[];const b=bound({take:(...a)=>{calls.push(a);return a[0]==="deny"?"rate_budget":null}},{allowed:m=>m!=="sendTransaction",clock:()=>now,maxCalls:2,maxMillis:100});assert.equal(b.take("sendTransaction",[]),"credit_budget");assert.equal(b.take("deny",[]),"rate_budget");assert.equal(b.remaining(),2);assert.equal(b.take("getTransaction",[]),null);assert.equal(b.take("getBlock",[]),null);assert.equal(b.take("getBlock",[]),"credit_budget");assert.deepEqual(calls.map(x=>x.slice(2)),[[4,8],[4,8],[4,8]]);const b2=bound({take:()=>null},{allowed:()=>true,clock:()=>now,maxMillis:100});now=100;assert.equal(b2.take("getBlock",[]),"credit_budget")});
function fixture(){const states=new Map(),calls=[],n=new Map();const store={get:k=>states.get(k),market:()=>true,snapshot:()=>({candles:[1],coverage:{gap:true,partialCandidate:true}})};const source={sync:async m=>{calls.push(["sync",m]);const i=(n.get(m)??0)+1;n.set(m,i);states.set(`sync:${m}`,i===2?{head:"new"}:{flight:{before:`page-${i}`}});return {caughtUp:i===2,events:1}},backfill:async m=>{calls.push(["history",m]);states.set(`backfill:${m}`,{done:true});return {finished:true,events:2}}};return {store,source,calls,states,budget:{open:()=>true,remaining:()=>100,report:()=>({calls:0})}};}
test("fair rounds advance each persisted sync cursor then history without repeating completed head",async()=>{const f=fixture();const r=await refresh({...f,mints});assert.deepEqual(f.calls,[...mints.map(m=>["sync",m]),...mints.map(m=>["sync",m]),...mints.map(m=>["history",m])]);for(const row of r.rows){assert.equal(row.syncPages,2);assert.equal(row.historyPages,1);assert.equal(row.events,4);assert.equal(row.coverage.gap,true);assert.equal(row.progress.historyDone,true);}assert.equal(r.executionAuthorized,false)});
test("no progress, unknown market and failed page never retry",async()=>{const f=fixture();let calls=0;const r=await refresh({...f,mints,store:{...f.store,market:m=>m!==mints[2]},source:{sync:async m=>{calls++;if(m===mints[1])throw Error("rate_budget");return {caughtUp:false,events:0}},backfill:async()=>{throw Error("unexpected")}}});assert.equal(calls,2);assert.deepEqual(r.rows.map(x=>x.reason),["cursor-not-advanced","rate_budget","market-not-indexed"]);});
test("budget and round limit stop further pages while retaining cursor",async()=>{const f=fixture();const r=await refresh({...f,mints,maxRounds:1});assert.equal(f.calls.length,3);assert.ok(r.rows.every(x=>x.progress.headPending&&x.reason==="maintenance-round-limit"));const g=fixture();const q=await refresh({...g,mints,budget:{open:()=>g.calls.length===0,remaining:()=>100,report:()=>({calls:g.calls.length})}});assert.equal(g.calls.length,1);assert.ok(q.rows.every(x=>x.reason==="maintenance-budget"));await assert.rejects(refresh({...f,mints:[mints[0],mints[0],mints[2]]}));});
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
