import test from "node:test";
import assert from "node:assert/strict";
import {quote,U64_MAX} from "../../packages/sdk/quote.ts";
const SOL=1_000_000_000n,entry=1_000_000_000n;
const base={margin:SOL,leverage:100n,entry,mark:entry*2n,side:"long",permissionless:false,
  terms:{cap:4n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:10_000_000n}};
const explicit={...base,terms:{...base.terms,cap:0n},profitReserve:200n*SOL};
test("legacy positions keep their exact payoff; explicit reserve permits >4x margin",()=>{
  assert.equal(quote(base).pnl,4n*SOL);
  assert.equal(quote(explicit).pnl,100n*SOL);
  assert.equal(quote({...explicit,mark:entry*10n}).pnl,200n*SOL);
  assert.equal(quote({...explicit,mark:entry*10n}).reason,"CAP");
  assert.equal(quote({...explicit,mark:entry/2n}).pnl,-SOL);
});
test("explicit reserve must be funded, bounded and distinguished from legacy",()=>{
  for(const args of [{...base,profitReserve:5n*SOL},{...explicit,profitReserve:undefined},
    {...explicit,profitReserve:0n},{...explicit,profitReserve:U64_MAX},{...explicit,side:"short",profitReserve:101n*SOL}])
    assert.throws(()=>quote(args));
  assert.equal(quote({...base,profitReserve:4n*SOL}).reserve,4n*SOL);
});
test("integer settlement conserves isolated balances in 20,000 synthetic cases",()=>{
  let seed=42n;const rand=n=>{seed=(seed*1664525n+1013904223n)%4294967296n;return seed%n;};
  for(let i=0;i<20000;i++){
    const margin=10000n+rand(10n*SOL),leverage=1n+rand(100n),side=i%2?"long":"short";
    const reserve=side==="short"?1n+rand(margin*leverage):1n+rand(500n*SOL);
    const x=quote({...explicit,margin,leverage,side,profitReserve:reserve,mark:1n+rand(entry*8n),permissionless:true});
    const lp=reserve*2n;
    assert.ok(x.pnl<=reserve&&x.pnl>=-margin&&lp-x.pnl>=reserve);
    assert.equal(lp+margin,lp-x.pnl+x.payout+x.closeFee+x.reward);
  }
});
