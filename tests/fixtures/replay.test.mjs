import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parsePriceReplay, replayPrices } from "../../packages/sdk/replay.ts";
import { decodeDardoError } from "../../packages/sdk/instructions.ts";
import { quote } from "../../packages/sdk/quote.ts";

const fixture = JSON.parse(readFileSync(new URL("gate3a-market.json", import.meta.url)));

test("replay publishes exact integer prices in deterministic order", async () => {
  const actual = [];
  await replayPrices(fixture, async (price) => {
    await Promise.resolve();
    actual.push([price.sequence, price.offsetSeconds, price.mark]);
  });
  assert.deepEqual(actual, [
    [1n, 0n, 1000000000000000000n], [2n, 5n, 1500000000000000000n],
    [3n, 10n, 1085000000000000000n], [4n, 15n, 1000000000000000000n],
  ]);
});

test("replay validates all rows before publishing and stops on rejected submission", async () => {
  for (const invalid of [
    { ...fixture, mode: "LIVE" },
    { ...fixture, prices: [...fixture.prices, { sequence: "5", offsetSeconds: "15", mark: "1" }] },
    { ...fixture, prices: [...fixture.prices, { sequence: "9", offsetSeconds: "16", mark: "1" }] },
    { ...fixture, prices: [...fixture.prices, { sequence: "5", offsetSeconds: "16", mark: 1 }] },
    { ...fixture, prices: [...fixture.prices, { sequence: "5", offsetSeconds: "16", mark: "0" }] },
  ]) await assert.rejects(replayPrices(invalid, async () => assert.fail("published an invalid fixture")),
    /labelled|decimal|out of order/);
  const attempts = [];
  await assert.rejects(replayPrices(fixture, async ({ sequence }) => {
    attempts.push(sequence);
    if (sequence === 2n) throw new Error("publication rejected");
  }), /publication rejected/);
  assert.deepEqual(attempts, [1n, 2n]);
});

test("a gap that exhausts margin pays no keeper reward", () => {
  const [entry, cap] = parsePriceReplay(fixture);
  const result = quote({
    margin: 1_000_000_000n, leverage: 10n, entry: entry.mark, mark: cap.mark, side: "short", permissionless: true,
    terms: { cap: 4n, openBps: 6n, closeBps: 6n, koBps: 8500n, rewardCap: 10_000_000n },
  });
  assert.equal(result.reason, "KO");
  assert.equal(result.payout, 0n);
  assert.equal(result.reward, 0n);
});

test("SDK decodes Anchor errors with program code and numeric identifier", () => {
  assert.deepEqual(decodeDardoError([
    "Program log: AnchorError thrown in programs/adaptive-perps/src/instructions/markets.rs:42. Error Code: WrongUpgradeAuthority. Error Number: 6004. Error Message: Only the program upgrade authority can initialize configuration.",
  ]), { name: "WrongUpgradeAuthority", number: 6004, message: "Only the program upgrade authority can initialize configuration" });
  assert.equal(decodeDardoError(["Program failed: opaque transport error"]), null);
});

test("keeper reconciliation tracks retries without an unbounded or busy queue", async () => {
  const { keeperIndex } = await import("../../packages/sdk/keeper-index.ts");
  const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
  const { PublicKey } = await import("@solana/web3.js");
  const key = new PublicKey(new Uint8Array(32).fill(8));
  const candidate = { market: key, owner: key, nonce: 1n };
  const index = keeperIndex(dardoInstructions({}), [candidate, candidate]);
  await index.reconcile(0, async () => ["submit-failed"]);
  await index.reconcile(9999, async () => assert.fail("Candidate must back off"));
  assert.deepEqual(index.status(), { pending: 1, lastPass: 0, confirmed: 0, failures: 1 });
  await index.reconcile(10000, async () => ["submitted"]);
  assert.deepEqual(index.status(), { pending: 0, lastPass: 10000, confirmed: 1, failures: 1 });
});
