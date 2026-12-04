import test from 'node:test';
import assert from 'node:assert/strict';
import {riskEnvelope} from '../../services/market-data/risk-envelope.mjs';
const SOL=1000000000n;
const base={samples:Array.from({length:61},(_,i)=>({time:i*5,a:1000000000n,b:1000100000n})),
  sourceA:'fixture-A',sourceB:'fixture-B',independentEvidence:true,bufferBps:4n,capital:1000n*SOL,
  maxOracleLoss:SOL,requestedGrossOi:200n*SOL,requestedPositionNotional:100n*SOL,requestedReserve:300n*SOL};
test('100x requires an explicit narrow two-source error envelope and finite budgets',()=>{
  const x=riskEnvelope(base);assert.equal(x.observedDisagreementBps,'1');assert.equal(x.roundTripBps,'11');
  assert.equal(x.tiers.at(-1).koMoveBps,'79');assert.equal(x.tiers.at(-1).maxMargin,String(SOL));
  assert.equal(x.tiers.at(-1).scenarioEligible,true);assert.equal(x.executionAuthorized,false);
  assert.equal(riskEnvelope({...base,bufferBps:25n}).tiers.at(-1).scenarioEligible,false);
});
test('no evidence, duplicates and missing synchronized samples fail closed',()=>{
  for(const args of [{independentEvidence:false},{sourceB:base.sourceA},{samples:base.samples.slice(0,20)},
    {samples:base.samples.map((x,i)=>({...x,time:i*11}))}]) {
    const r=riskEnvelope({...base,...args});assert.equal(r.executionAuthorized,false);assert.equal(r.tiers.length,0);
  }
});
test('gross notional scales to bounded oracle-error loss, not spot TVL',()=>{
  const x=riskEnvelope({...base,maxOracleLoss:SOL/100n});
  assert.ok(BigInt(x.scenarioOracleLossCeiling)<=SOL/100n);
  assert.ok(BigInt(x.grossOiCeiling)<base.requestedGrossOi);
  assert.equal(x.totalReserveCeiling,String(300n*SOL));
});
