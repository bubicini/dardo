import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityV2} from '../../services/market-data/capacity-v2.mjs';
const SOL=1000000000n;
const input={capital:100n*SOL,reserved:0n,longOi:0n,shortOi:0n,side:'long',leverage:100,usable:77n*SOL,
  solUsdCents:6500n,sourceCap:100,marketCap:100,globalCap:100,independentSourcesVerified:true,sourceHealthy:true,listingVerified:true,
  budget:{maxPositionNotional:100n*SOL,maxGrossOi:200n*SOL,maxSkew:100n*SOL,maxLongOi:150n*SOL,maxShortOi:150n*SOL,
    aggregateProfitLimit:20n*SOL,stressLossLimit:10n*SOL,existingStressLoss:0n,stressMoveBps:400n,utilizationBps:3000n}};
test('hypothetical 100x 1 SOL margin no longer constrained by spot depth/4',()=>{
  const r=capacityV2(input); assert.equal(r.maxMargin,String(SOL));assert.equal(r.maxNotional,String(100n*SOL));
  assert.equal(r.reserve,String(4n*SOL));assert.equal(r.executionAuthorized,false);assert.equal(r.shadowEligible,true);
});
test('reject missing risk budget, unhealthy source, single source, listing below floor',()=>{
  for(const args of [{budget:null},{sourceHealthy:false},{independentSourcesVerified:false},{usable:76n*SOL},{listingVerified:false},{sourceCap:10}]){
    const r=capacityV2({...input,...args});assert.equal(r.shadowEligible,false);assert.equal(r.executionAuthorized,false);
  }
});
test('aggregate skew, OI, reserve and stress limit cannot be bypassed',()=>{
  for(const args of [{longOi:100n*SOL},{reserved:20n*SOL},{budget:{...input.budget,existingStressLoss:10n*SOL}}])
    assert.equal(capacityV2({...input,...args}).maxMargin,'0');
  const reduce=capacityV2({...input,side:'short',longOi:100n*SOL});assert.equal(reduce.maxMargin,String(SOL));
});
test('integer stress bounds across deterministic scenarios',()=>{
  let seed=42n,count=0;const rand=n=>{seed=(seed*1664525n+1013904223n)%4294967296n;return seed%n;};
  for(let i=0;i<10000;i++){
    const leverage=Number(rand(100n))+1, longOi=rand(150n)*SOL,shortOi=rand(150n)*SOL,reserved=rand(20n)*SOL;
    const b={...input.budget,existingStressLoss:rand(11n)*SOL,stressMoveBps:1n+rand(2000n)};
    const side=i%2?'long':'short',r=capacityV2({...input,longOi,shortOi,reserved,side,leverage,budget:b});
    assert.equal(r.executionAuthorized,false);
    if(!r.shadowEligible)continue;
    const n=BigInt(r.maxNotional),m=BigInt(r.maxMargin),reserve=BigInt(r.reserve),stress=BigInt(r.incrementalStress);
    const L=longOi+(side==='long'?n:0n),S=shortOi+(side==='short'?n:0n);
    assert.ok(m>=10000n&&n===m*BigInt(leverage));assert.ok(n<=b.maxPositionNotional&&L+S<=b.maxGrossOi);
    assert.ok(L<=b.maxLongOi&&S<=b.maxShortOi&&(L>S?L-S:S-L)<=b.maxSkew);
    assert.ok(reserved+reserve<=b.aggregateProfitLimit&&(reserved+reserve)*10000n<=input.capital*b.utilizationBps);
    assert.ok(b.existingStressLoss+stress<=b.stressLossLimit);count++;
  }
  assert.ok(count>100);console.log('eligible arithmetic scenarios',count);
});

test('explicit reserve supports extended upside without inventing LP capital',()=>{
  const args={...input,capital:1000n*SOL,profitReserve:200n*SOL,
    budget:{...input.budget,aggregateProfitLimit:300n*SOL}};
  const r=capacityV2(args);assert.equal(r.maxMargin,String(SOL));assert.equal(r.reserve,String(200n*SOL));
  assert.equal(r.shadowEligible,true);assert.equal(r.executionAuthorized,false);
  assert.equal(capacityV2({...args,capital:100n*SOL}).maxMargin,'0');
  assert.equal(capacityV2({...args,side:'short'}).shadowEligible,false);
  assert.equal(capacityV2({...args,budget:{...args.budget,stressLossLimit:SOL}}).maxMargin,String(SOL/4n));
});
