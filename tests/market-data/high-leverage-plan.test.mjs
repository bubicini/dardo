import test from "node:test";
import assert from "node:assert/strict";
import {orderTarget,compileHighLeveragePolicy} from "../../services/market-data/high-leverage-plan.mjs";
const S=1000000000n;
const evidence={samples:Array.from({length:61},(_,i)=>({time:i*5,a:S,b:S+100000n})),sourceA:"fixture-pool-a",sourceB:"fixture-pool-b",independentEvidence:true,bufferBps:4n};
const input={depth:5430227260n,depthFloor:2715113630n,age:3835945n,volatility:10n,capital:10n*S,
 sourceCap:100,marketCap:100,active:true,oracleHealthy:true,margin:S/10n,leverage:100,evidence,
 requestedGrossOi:40n*S,requestedPositionNotional:20n*S,maxOracleLoss:S/10n,totalReserveLimit:4n*S};
test("0.01, 0.1 and 1 SOL at 100x quote actual notional and funded maximum upside",()=>{
 for(const m of [S/100n,S/10n,S]){
  for(const side of ["long","short"]){
   const q=orderTarget({margin:m,leverage:100,side});
   assert.equal(q.notional,m*100n);assert.equal(q.reserve,m*20n);
   assert.equal(q.minimumLpCapital,m*50n);assert.equal(q.koMoveBps,79n);
   assert.equal(q.executionAuthorized,false);
  }
 }
});
test("nominal can exceed spot depth and LP capital; actual reserve and explicit stress limits bind",()=>{
 for(const side of ["long","short"]){
  const q=compileHighLeveragePolicy({...input,capital:5n*S,totalReserveLimit:2n*S,side});
  assert.equal(q.target.notional,10n*S);assert.ok(q.target.notional>input.depth);
  assert.ok(q.scenarioEligible);assert.equal(q.executionAuthorized,false);
  assert.equal(q.remainingProfitReserve,2n*S);assert.equal(q.policy.maxPositionNotional,20n*S);
 }
});
test("single source, missing evidence, volatile or gapped oracle cannot pass 100x",()=>{
 for(const override of [{sourceCap:10},{marketCap:10},{evidence:undefined},{volatility:26n},{oracleHealthy:false},
  {evidence:{...evidence,bufferBps:25n}},{evidence:{...evidence,samples:evidence.samples.slice(0,10)}},{depth:1n}]){
   assert.equal(compileHighLeveragePolicy({...input,...override}).scenarioEligible,false);
 }
});
test("limits do not silently reduce signed profit; exposure and real capital still matter",()=>{
 const q=compileHighLeveragePolicy({...input,capital:S/5n,totalReserveLimit:80000000n,maxOracleLoss:10000000n});
 assert.equal(q.target.reserve,2n*S);assert.ok(q.reasons.includes("profit-reserve-capacity"));
 assert.ok(compileHighLeveragePolicy({...input,longOi:20n*S}).reasons.includes("notional-or-skew-capacity"));
 assert.ok(compileHighLeveragePolicy({...input,reserved:3n*S}).reasons.includes("profit-reserve-capacity"));
 assert.ok(compileHighLeveragePolicy({...input,maxOracleLoss:100000n}).reasons.includes("notional-or-skew-capacity"));
 assert.throws(()=>orderTarget({margin:S/100n,leverage:100,side:"short",profitReserve:2n*S}));
});
test("smaller explicitly chosen profit target is possible, not an invisible haircut",()=>{
 const q=orderTarget({margin:S/10n,leverage:100,profitReserve:S/5n});
 assert.equal(q.notional,10n*S);assert.equal(q.reserve,S/5n);assert.equal(q.minimumLpCapital,S/2n);
 assert.equal(q.maxGrossProfitRoiBps,20000n);assert.equal(q.profitCapMoveBps,200n);
});
