import assert from "node:assert/strict";
import { test } from "node:test";
import legacy from "../../packages/idl/adaptive_perps.json" with { type: "json" };
import pilot from "../../packages/idl/pilot/adaptive_perps.json" with { type: "json" };
import { pilotCapacity } from "../../packages/sdk/pilot.ts";

test("pilot IDL is strictly additive to Gate 4C discriminators, schemas and errors", () => {
  assert.equal(pilot.address, legacy.address);
  assert.deepEqual(pilot.metadata, legacy.metadata);
  for (const key of ["instructions", "accounts", "events", "errors", "types"]) {
    const previous = new Set(legacy[key].map(item => item.name));
    assert.deepEqual(pilot[key].filter(item => previous.has(item.name)), legacy[key], key);
  }
  assert.deepEqual(pilot.instructions.filter(ins => !legacy.instructions.some(old => old.name === ins.name))
    .map(ins => ins.name), ["initialize_pilot_envelope", "initialize_pilot_market"]);
});

test("pilot SDK quotes capacity from the actual two constraints and integer roundings", () => {
  const SOL = 1_000_000_000n;
  const base = { cap: 1000n * SOL, spent: 0n, reserved: 0n, globalMax: 100, marketMax: 100, uncertaintyBps: 25 };
  for (const leverage of [25, 50, 100]) {
    for (const [capital, maxMargin] of [[SOL / 10n, 15_000_000n], [SOL, 150_000_000n],
      [10n * SOL, 1_500_000_000n], [100n * SOL, 15n * SOL], [1000n * SOL, 150n * SOL]]) {
      assert.deepEqual(pilotCapacity({ ...base, capital, leverage }), { leverageCeiling: 100, maxMargin });
    }
  }
  assert.equal(pilotCapacity({ ...base, capital: 6_666_666_666n, leverage: 100 }).maxMargin, 999_999_999n);
  assert.equal(pilotCapacity({ ...base, capital: 6_666_666_667n, leverage: 100 }).maxMargin, SOL);
  assert.equal(pilotCapacity({ ...base, capital: 1000n * SOL, cap: 4n * SOL, spent: 1n, leverage: 100 }).maxMargin, 999_999_999n);
  assert.equal(pilotCapacity({ ...base, capital: 1000n * SOL, cap: 4n * SOL, reserved: 4n * SOL, leverage: 100 }).maxMargin, 0n);
  assert.equal(pilotCapacity({ ...base, capital: 1000n * SOL, uncertaintyBps: 26, leverage: 100 }).maxMargin, 0n);
});
