import test from "node:test";
import assert from "node:assert/strict";
import {createOracleTransitionGuard} from "../../services/hybrid/oracle-transition.mjs";
function fixture(){
 const limits={maxPositionNotional:2000000000n,maxPositionReserve:20000000n,maxTotalReserved:200000000n,maxGrossOi:4000000000n,maxSkew:2000000000n,maxLeverage:100};
 return {book:{maxLeverage:100,active:true,terms:{cap:0},reserved:0n,totalLocked:0n,longOi:0n,shortOi:0n},master:{version:1,capital:1000000000n,protectedFloor:100000000n,reserved:0n},bucket:{active:false,reserved:0n,longOi:0n,shortOi:0n,pairedNotional:0n,limits},policy:null};
}
function activate(s){
 s.book.active=false;s.book.terms.cap=255;s.bucket.active=true;
 s.policy={limits:{...s.bucket.limits,minDepth:10000000000n,minAge:2592000n,maxVolatilityBps:25,utilizationBps:4000}};
 return s;
}
test("default denies marker; explicit guard accepts inactive then retired",()=>{
 const s=fixture(),guard=createOracleTransitionGuard({allowTransition:true});
 assert.deepEqual(guard(s),{hybridActivated:false,bucketActive:false});
 activate(s);assert.throws(()=>createOracleTransitionGuard()(s),/Unapproved/);
 assert.deepEqual(guard(s),{hybridActivated:true,bucketActive:true});
 assert.throws(()=>guard(fixture()),/Inactive bootstrap changed/);
});
test("retired supports paused bucket, changing backed capital, tightened policy",()=>{
 const s=activate(fixture()),guard=createOracleTransitionGuard({allowTransition:true});
 s.bucket.active=false;s.master.capital=990000000n;s.master.reserved=10000000n;s.bucket.reserved=10000000n;
 s.policy.limits.maxLeverage=10;
 assert.deepEqual(guard(s),{hybridActivated:true,bucketActive:false});
});
test("refuses intermediate states, exposed legacy, weakened policy or impossible counters",()=>{
 const guard=()=>createOracleTransitionGuard({allowTransition:true});
 for(const change of [s=>{s.policy=null},s=>{s.book.active=true},s=>{s.book.longOi=1n},s=>{s.policy.limits.maxLeverage=101},s=>{s.policy.limits.minDepth=1n},s=>{s.master.reserved=950000000n},s=>{s.bucket.reserved=1n}]){
  const s=activate(fixture());change(s);assert.throws(()=>guard()(s));
 }
 const s=fixture();s.bucket.active=true;assert.throws(()=>guard()(s));
});
