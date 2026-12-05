import test from "node:test";
import assert from "node:assert/strict";
import {quote} from "../../packages/sdk/quote.ts";
import * as core from "../../services/hybrid/clearing.mjs";
test("independent shared-vault leg matches deployed SDK voluntary gross PnL and KO/CAP semantics in 3000 deterministic cases",()=>{
 const S=1000000000n,P=1000000000000000000n;
 let seed=20261204n;const rand=n=>{seed=(seed*1664525n+1013904223n)%4294967296n;return seed%n;};
 for(let i=0;i<3000;i++){
  const s=core.createLedger({vault:100n*S,floor:10n*S,protocolOwner:"D",wallets:[["A",100n*S],["D",100n*S]],markets:[{id:"NIO",maxGross:10000n*S,maxReserve:90n*S,maxSkew:10000n*S,maxLeverage:100}]});
  const margin=10000000n+rand(S),leverage=1+Number(rand(100n)),entry=P+rand(S),side=i%2?"long":"short",n=margin*BigInt(leverage),profitCap=side==="short"&&n<S?n:S,mark=1n+rand(4000000000n)*1000000000n;
  const x=core.openVault(s,"NIO",{owner:"A",side,margin,leverage,entry,profitCap});
  const actual=core.quoteClose(x.state,x.position.id,mark)[0];
  const sdk=quote({margin,leverage:BigInt(leverage),entry,mark,side,permissionless:false,profitReserve:profitCap,terms:{cap:0n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:0n}});
  assert.equal(actual.pnl,sdk.pnl);assert.equal(actual.payout,sdk.payout);assert.equal(actual.fee,sdk.closeFee);assert.equal(actual.ko,sdk.reason==="KO");assert.equal(actual.cap,sdk.reason==="CAP");assert.equal(x.position.legs[0].fee,sdk.openFee);
 }
});
