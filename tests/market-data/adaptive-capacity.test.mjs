import test from "node:test";
import assert from "node:assert/strict";
import {compileAdaptivePolicy,adaptiveEntry,capacityAtMinimum,MIN_MARGIN,SOL} from "../../services/market-data/adaptive-capacity.mjs";
const capital=200000000n,age=3000000n;
const state=(depth,extra={})=>({depth,capital,age,volatility:100n,sourceCap:10,active:true,oracleHealthy:true,...extra});
const candidate=(depth,extra={})=>{const s=state(depth,extra);return {...s,...compileAdaptivePolicy(s)};};
test("real priority observations do not inherit a ten-SOL floor",()=>{
 for(const depth of [17109281045n,7783931421n,5430227260n]){
  const s=candidate(depth);assert.ok(s.policy.minDepth<10n*SOL);
  assert.deepEqual(capacityAtMinimum(s),{long:10,short:10});
  assert.equal(s.executionAuthorized,false);
  assert.ok(s.policy.maxPositionNotional<=s.policy.minDepth/20n);
  assert.ok(s.policy.maxTotalReserved<=capital*3n/10n);
 }
});
test("small markets scale to 1x and 2x; dust fails the minimum order",()=>{
 assert.deepEqual(capacityAtMinimum(candidate(800000000n)),{long:2,short:2});
 assert.deepEqual(capacityAtMinimum(candidate(400000000n)),{long:1,short:1});
 assert.equal(candidate(399999999n).policy,null);
 assert.equal(candidate(0n).policy,null);
 assert.equal(candidate(800000000n,{capital:0n}).policy,null);
});
test("low leverage survives normal volatility; high tier narrows independently",()=>{
 const s=candidate(5430227260n);
 assert.deepEqual(capacityAtMinimum({...s,volatility:301n}),{long:5,short:5});
 assert.deepEqual(capacityAtMinimum({...s,volatility:501n}),{long:0,short:0});
 assert.deepEqual(capacityAtMinimum({...s,sourceCap:2}),{long:2,short:2});
 assert.deepEqual(capacityAtMinimum({...s,oracleHealthy:false}),{long:0,short:0});
 assert.deepEqual(capacityAtMinimum({...s,depth:s.policy.minDepth-1n}),{long:0,short:0});
});
test("reserve, position, directional and gross limits cannot be bypassed",()=>{
 const s=candidate(5430227260n),entry=(extra)=>adaptiveEntry({...s,side:"long",margin:MIN_MARGIN,leverage:2,...extra});
 assert.ok(entry({}).eligible);
 assert.ok(entry({margin:MIN_MARGIN-1n}).reasons.includes("minimum-margin"));
 assert.ok(entry({reserved:s.policy.maxTotalReserved}).reasons.includes("reserve-capacity"));
 assert.ok(entry({requestedReserve:s.policy.maxPositionReserve+1n}).reasons.includes("reserve-capacity"));
 assert.ok(entry({longOi:s.policy.maxSkew}).reasons.includes("skew"));
 assert.ok(entry({longOi:s.policy.maxGrossOi/2n,shortOi:s.policy.maxGrossOi/2n}).reasons.includes("gross-oi"));
 assert.ok(entry({margin:s.policy.maxPositionNotional}).reasons.includes("position-notional"));
 assert.ok(entry({side:"short",requestedReserve:MIN_MARGIN*2n+1n}).reasons.includes("reserve-capacity"));
});
test("age and source ceilings bind policy compiler; market cap is not an input",()=>{
 assert.equal(candidate(800000000n,{age:3599n}).policy,null);
 assert.equal(candidate(17109281045n,{sourceCap:1}).policy.maxLeverage,1);
 assert.equal(candidate(17109281045n,{age:3600n}).policy.maxLeverage,5);
 assert.throws(()=>candidate(-1n),/invalid-risk-input/);
});
