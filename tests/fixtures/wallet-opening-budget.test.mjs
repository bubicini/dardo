import test from "node:test";
import assert from "node:assert/strict";
import { walletOpeningBudget } from "../../apps/web/app/r07/live/wallet-opening-budget.ts";

const costs = { marginRent: 1500000n, positionRent: 1850000n, maxFee: 23000n };
test("fresh wallet can fund a first trade without a margin account", () => {
  assert.deepEqual(walletOpeningBudget(10000000n,0n,false,costs), {
    overhead:3373000n, walletSpendable:6627000n, available:6627000n, canPayOverhead:true,
  });
});
test("returning wallet keeps free trading balance and does not pay existing margin rent again", () => {
  assert.deepEqual(walletOpeningBudget(10000000n,2000000n,true,costs), {
    overhead:1873000n, walletSpendable:8127000n, available:10127000n, canPayOverhead:true,
  });
});
test("free balance cannot substitute for rent and fee paid from wallet", () => {
  assert.deepEqual(walletOpeningBudget(1872999n,99999999n,true,costs), {
    overhead:1873000n, walletSpendable:0n, available:0n, canPayOverhead:false,
  });
  assert.equal(walletOpeningBudget(1873000n,10000n,true,costs).available,10000n);
});
test("unknown or invalid costs or balances fail closed", () => {
  assert.equal(walletOpeningBudget(null,0n,false,costs),null);
  assert.equal(walletOpeningBudget(10000000n,0n,false,null),null);
  assert.equal(walletOpeningBudget(-1n,0n,false,costs),null);
  assert.equal(walletOpeningBudget(10000000n,-1n,false,costs),null);
  assert.equal(walletOpeningBudget(10000000n,0n,false,{...costs,maxFee:0n}),null);
});
