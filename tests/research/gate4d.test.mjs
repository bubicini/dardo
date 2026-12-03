import assert from "node:assert/strict";
import { test } from "node:test";
import { directionalDepth } from "../../scripts/gate4d/dlmm.mjs";
import { constantProductDepth, deviation, exposure, feeDrag, integerSqrt, payoff, policyGate,
  reportWindow, SOL, TIERS } from "../../scripts/gate4d/risk.mjs";

const Q = 1n << 64n;

test("constant product uses directional square-root math rounded down", () => {
  assert.equal(integerSqrt(0n), 0n);
  assert.equal(integerSqrt(999n), 31n);
  assert.deepEqual(constantProductDepth(1000n * SOL), { up: 4_987_562_112n, down: 5_012_562_893n });
  assert.throws(() => constantProductDepth(0n));
});

test("DLMM uses bins, active balance and the appropriate quote side", () => {
  const bins = [
    { id: -1, x: 200n, y: 100n, price: Q * 995n / 1000n },
    { id: 0, x: 150n, y: 300n, price: Q },
    { id: 1, x: 200n, y: 100n, price: Q * 1005n / 1000n },
    { id: 2, x: 1_000_000n, y: 1_000_000n, price: Q * 102n / 100n },
  ];
  const direct = directionalDepth(bins, 0, false);
  assert.deepEqual([direct.up, direct.down, direct.depth], [350n, 400n, 350n]);
  const inverse = directionalDepth(bins, 0, true);
  assert.deepEqual([inverse.up, inverse.down, inverse.depth], [400n, 350n, 350n]);
  assert.throws(() => directionalDepth(bins.slice(2), 0, false), /missing-active-bin-price/);
  assert.throws(() => directionalDepth([...bins, { id: -2, x: 1n, y: 1n, price: Q }], 0, false),
    /inconsistent-bin-price/);
});

test("a joint window requires full elapsed coverage and does not forward-fill outages", () => {
  const rows = Array.from({ length: 61 }, (_, i) => ({ slot: i + 100, timestamp: i * 5 + 500,
    pump: { mark: "100000", depth: "100" },
    dlmm: { mark: i < 55 ? "100030" : "100060", depth: i === 10 ? "45" : "50" } }));
  const out = reportWindow(rows, ["pump", "dlmm"]);
  assert.equal(out.complete, true);
  assert.equal(out.agreement, 6n);
  assert.equal(out.metrics.dlmm.volatility, 3n);
  assert.equal(out.metrics.dlmm.minDepth, 45n);
  assert.equal(out.metrics.dlmm.spotFast, 1n);
  assert.equal(deviation(100001n, 100000n), 1n);
  assert.equal(reportWindow(rows.slice(1), ["pump", "dlmm"]).complete, false);
  assert.equal(reportWindow(rows.filter(row => ![110, 111].includes(row.slot)), ["pump", "dlmm"]).complete, false);
  rows[35].dlmm = { error: "stale" };
  assert.equal(reportWindow(rows, ["pump", "dlmm"]).complete, false);
  assert.equal(reportWindow(rows, ["pump"]).complete, true);
});

test("aggregate extraction accounts for offsetting exposure, custody and account splitting", () => {
  const limits = exposure({ depth: 5n * SOL, capital: 10n * SOL, tier: TIERS[2] });
  assert.equal(limits.oi, 5n * SOL);
  assert.equal(limits.oneSided, 2_500_000_000n);
  assert.equal(limits.favorableWithOffsets, 3_750_000_000n);
  const pilot = exposure({ depth: 5n * SOL, capital: 10n * SOL, tier: TIERS[2], liabilityBudget: SOL / 10n });
  assert.equal(pilot.fundedMargin, 25_000_000n);
  const single = payoff({ margin: pilot.fundedMargin, leverage: 100n, moveBps: 400n });
  assert.deepEqual(single, { pnl: 100_000_000n, net: 97_000_000n, reserve: 100_000_000n, reason: "CAP" });
  const wallet = payoff({ margin: 1_000_000n, leverage: 100n, moveBps: 400n });
  assert.equal(wallet.net * 25n, single.net);
  assert.equal(payoff({ margin: pilot.fundedMargin, leverage: 100n, moveBps: -100n }).reason, "KO");
  assert.equal(payoff({ margin: pilot.fundedMargin, leverage: 100n, moveBps: -400n, side: "short" }).reason, "CAP");
});

test("fee recapture eliminates the scenario cost and never authorizes zero-cost exposure", () => {
  const venue = { turnover: 50n * SOL, feeBps: 25n, recapturedBps: 0n };
  assert.equal(feeDrag([venue]), 250_000_000n);
  assert.equal(feeDrag([{ ...venue, recapturedBps: 9000n }]), 25_000_000n);
  assert.equal(feeDrag([{ ...venue, recapturedBps: 10_000n, replenishments: 12n }]), 0n);
  const tier = TIERS[0];
  const base = { ready: true, distinct: true, fresh: true, overlap: false, tier,
    age: tier.age, depth: tier.depth, volatility: tier.volatility, agreement: 10n,
    agreementLimit: 10n, extraction: 20n, certifiedCost: 40n, factor: 2n };
  assert.equal(policyGate(base), "ELIGIBLE_RESEARCH_ONLY");
  for (const changes of [{ fresh: false }, { distinct: false }, { overlap: true }, { ready: false }]) {
    assert.equal(policyGate({ ...base, ...changes }), "SOURCE");
  }
  for (const changes of [{ age: tier.age - 1 }, { depth: tier.depth - 1n },
    { volatility: tier.volatility + 1n }, { agreement: 11n }]) {
    assert.equal(policyGate({ ...base, ...changes }), "SCREEN");
  }
  assert.equal(policyGate({ ...base, certifiedCost: 0n }), "ECONOMICS");
  assert.equal(policyGate({ ...base, certifiedCost: 39n }), "ECONOMICS");
});
