// One read-only acceptance run using the Codespaces candidate pins and shared meter.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { utils } from "@coral-xyz/anchor";
import { TOKEN_2022 } from "../live/pumpswap.mjs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { asAddress, assert, decodeSwaps, TROLL } from "./wire.mjs";

const realReceipts = [
  { signature: "nKQAm6ybQaZUirX4j4Af3ZVNy3vBJPrpEqTNenb8DzV2nVv6u1uwndzxCi71q8mKLBSWM4EcNwSAjxRaCMnEi3u",
    slot: 477343731, instruction: "buy", base: "13407458976", quote: "4240420315" },
  { signature: "3rv5fyBZxbRQGHVB29gvevZanMAtzM9xuiB3BrX9mabpZQsYhXKkDdipaC8ucNh8VNJyFgRe2x4EbeND6Kibyb4F",
    slot: 477342825, side: "sell", base: "41120625", quote: "12978297" },
  { signature: "5yfWK2wo8RxfqaLQhkFVBdMJP3KoViyqJD5TqFMnscx5HuJmMY94GXGVDnyJyyuUwD6yZqx8TiXsjoFgUVnK1uDz",
    slot: 477338976, side: "buy", base: "24386686712", quote: "7699619037", userQuote: "7722717896", vaultQuote: "7715018276" },
  { signature: "26fGUiNwo81SyQmQgwQB9K9dWWoDFt6voHp5aLP6uwy7fCw6GCikidQ8X1MAUz2axvH5XKAbPxMdLSrC7PeLMjYh",
    slot: 477352673, side: "sell", base: "3270700000", quote: "1033626064", userQuote: "1030525183", vaultQuote: "1030783590",
    buyback: "258407" },
];
const token2022Hints = [
  "ANsAMz6DySYCU9wa1jr4iaUjybDPEkY441BGhTWRpump",
  "7GXgqrJbAwyuSJns1oFZ5Wnno3xnNhZc59Ti5roipump",
  "J3YGucjN813yWeCER9FNKZhy8yLstFhitMn8CbAgpump",
  "B5tVST6Y9xHAHkgSLBLpUgReHB6mjLUUMMZkbFg3pump",
  "23BL8GZXGEvDhLcT8wToxmgvcaEFJSeRVtGG25KNpump",
];
const emit = (kind, detail) => console.log(JSON.stringify({ kind, ...detail }));
const safeError = error => ({
  reason: /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : "acceptance-failed",
  rpcCode: Number.isSafeInteger(error?.rpcCode) ? error.rpcCode : undefined,
  receipt: /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(error?.receiptSignature ?? "") ? error.receiptSignature : undefined,
  slot: Number.isSafeInteger(error?.receiptSlot) ? error.receiptSlot : undefined,
  instruction: error?.swapInstruction,
  amounts: error?.amountProof,
});

const checks = {};
async function stage(name, action) {
  try {
    const evidence = await action();
    checks[name] = true;
    emit(name, evidence);
    return evidence;
  } catch (error) {
    checks[name] = false;
    emit(`${name}_FAILED`, safeError(error));
    return null;
  }
}

async function run(rpc, engine, store) {
  const checked = await engine.verify();
  emit("PROGRAMS", checked);
  const oldMint = await stage("OLD_MINT", async () => {
    const item = await engine.resolve(TROLL, { referenceSeed: false });
    assert(item, "old-mint-migration-not-found");
    const rows = await rpc("getSignaturesForAddress", [item.pool, { commitment: "finalized", limit: 37 }], 3);
    assert(rows.length === 37 && rows.every(row => row.signature !== item.signature), "old-migration-distance-unproven");
    return item;
  });
  const reference = oldMint ?? await stage("REFERENCE_SEED", async () => {
    const item = await engine.resolve(TROLL);
    assert(item, "missing-reference-migration");
    return item;
  });
  if (reference) {
    let positive;
    for (const { slot, signature, ...amounts } of realReceipts) await stage(`SWAP_${slot}`, async () => {
      const { observation, events } = await engine.inspectSwapReceipt({ slot, signature }, reference);
      const event = events.find(row => row.amountProof === "spl-cpi" &&
        Object.entries(amounts).every(([field, amount]) => row[field] === amount));
      assert(event, "handoff-amount-or-instruction-mismatch");
      positive ??= { observation, event };
      return { ...event, version: observation.version };
    });
    await stage("MUTATED_RECEIPT", async () => {
      assert(positive, "missing-positive-receipt");
      const { event, observation } = positive;
      const copy = structuredClone(observation);
      const ix = copy.meta.innerInstructions.find(group => group.index === event.outer).instructions[event.inner];
      const data = Buffer.from(utils.bytes.bs58.decode(ix.data));
      data[16 + 56] ^= 1;
      ix.data = utils.bytes.bs58.encode(data);
      try { decodeSwaps(copy, event.signature, reference, event.order, checked.revisions[1]); }
      catch (error) {
        assert(error.message === "swap-cpi-amount-mismatch", "unexpected-negative-result");
        return { signature: event.signature, reason: error.message };
      }
      throw new Error("mutated-receipt-accepted");
    });
  }

  const recent = await stage("RECENT_GRADUATIONS", async () => {
    const result = await engine.discover();
    assert(result.caughtUp && result.proofs.length, "no-graduation-in-bounded-page");
    return result;
  });
  const history = await stage("HISTORICAL_CATALOG", async () => {
    const result = await engine.discover({ historical: true });
    assert(result.cursor && result.cursor !== recent?.cursor && result.proofs.length, "historical-catalog-no-progress");
    assert(result.proofs.every(proof => store.proof(proof.mint)?.signature === proof.signature), "historical-catalog-proof-missing");
    return result;
  });

  async function sync(item) {
    assert(item, "no-compatible-market-in-bounded-page");
    const result = await engine.sync(item.mint);
    const snapshot = store.snapshot(item.mint, "5m");
    const trades = store.trades(item.mint, Number.MAX_SAFE_INTEGER);
    assert(result.caughtUp && snapshot.readiness.dataAvailable && snapshot.candles.length && trades.length &&
      BigInt(snapshot.market.reference.depth) > 0n && BigInt(snapshot.spot.price) > 0n && !snapshot.coverage.gap, "market-data-incomplete");
    return { mint: item.mint, pool: item.pool, tokenProgram: item.tokenProgram, symbol: item.symbol, name: item.name,
      metadataSource: item.metadataSource, reference: snapshot.market.reference, coverage: snapshot.coverage,
      spot: snapshot.spot, candles: snapshot.candles.length, lastCandle: snapshot.candles.at(-1),
      swaps: trades.length, firstReceipt: trades[0].signature,
      volume24h: snapshot.metrics?.volume24h ?? null };
  }

  const old = await stage("OLD_MARKET_DATA", () => sync(reference));
  const newMint = recent?.markets.find(mint => mint !== TROLL && store.market(mint)?.tokenProgram !== String(TOKEN_2022)) ??
    recent?.markets.find(mint => mint !== TROLL);
  const graduation = await stage("NEW_MARKET_DATA", () => sync(store.market(newMint ?? "")));
  const token2022 = await stage("TOKEN_2022_DATA", async () => {
    const candidates = [...new Set([...(recent?.markets ?? []), ...(history?.markets ?? []), ...token2022Hints])];
    for (const mint of candidates) {
      if (mint === newMint || mint === TROLL || !asAddress(mint)) continue;
      const item = await engine.resolve(mint);
      if (item?.tokenProgram === String(TOKEN_2022)) return sync(item);
    }
    throw new Error("no-compatible-token-2022-in-bounded-sample");
  });
  const extraMint = process.env.DARDO_GATE6_OLD_MINT;
  if (extraMint) await stage("ADDITIONAL_OLD_MARKET", async () => {
    assert(asAddress(extraMint) && extraMint !== TROLL && extraMint !== newMint && extraMint !== token2022?.mint, "invalid-old-mint");
    const market = await engine.resolve(extraMint, { referenceSeed: false });
    const through = store.get(`coverage:${TROLL}`)?.through ?? Math.floor(Date.now() / 1000);
    assert(market && market.time < through - 86400,
      "additional-old-migration-unproven");
    return sync(market);
  });
  await stage("BACKFILL", async () => {
    assert(old, "missing-sync-anchor");
    const result = await engine.backfill(old.mint);
    assert(result?.eligible && result.next !== result.before, "backfill-no-verified-progress");
    return { ...result, coverage: store.snapshot(old.mint, "5m").coverage };
  });
  await stage("INDEPENDENT_MARKETS", async () => {
    const results = [old, graduation, token2022];
    assert(results.every(Boolean) && new Set(results.map(item => item.pool)).size === 3 &&
      new Set(results.map(item => item.mint)).size === 3, "independent-market-evidence-incomplete");
    return { markets: results.map(item => item.mint) };
  });
  return [old, graduation, token2022].filter(Boolean);
}

const maxReads = 240;
let governor, store, start, folder, reads = 0;
try {
  const token = process.env.HELIUS_API_KEY?.trim();
  assert(token && process.env.DARDO_HELIUS_BUDGET_DB, "developer-mainnet-unconfigured");
  const pins = JSON.parse(readFileSync(process.env.DARDO_SOURCE_SHADOW_PINS ?? ".dardo-data/pins.candidate.json", "utf8"));
  governor = configuredGovernor();
  start = governor.status();
  assert(start.active && start.open, "credit_budget");
  const budget = { take(...args) {
    if (reads >= maxReads) return "credit_budget";
    const deny = governor.take(...args);
    if (!deny) reads++;
    return deny;
  } };
  const rpc = mainnetRead(token, budget);
  folder = mkdtempSync(join(tmpdir(), "dardo-gate6-"));
  const path = join(folder, "acceptance.sqlite");
  store = storeAt(path);
  await rpc("getGenesisHash", [], 1);
  const results = await run(rpc, sourceEngine(rpc, store, compatibility(rpc, pins)), store);
  store.close();
  store = storeAt(path);
  await stage("PERSISTENT_ISOLATION", async () => {
    assert(results.length === 3 && results.every(item =>
      store.market(item.mint)?.pool === item.pool && store.proof(item.mint) && store.get(`sync:${item.mint}`)?.head &&
      store.trades(item.mint, Number.MAX_SAFE_INTEGER).some(receipt => receipt.signature === item.firstReceipt)),
    "missing-persisted-market-series");
    return { markets: results.map(item => item.mint) };
  });
  const accepted = Object.values(checks).every(Boolean);
  emit("ACCEPTANCE", { accepted, checks });
  if (!accepted) process.exitCode = 1;
} catch (error) {
  emit("BLOCKED", safeError(error));
  process.exitCode = 1;
} finally {
  if (start) {
    const end = governor.status();
    emit("USAGE_ESTIMATE", { reads, maxReads, sharedCalls: end.calls - start.calls,
      sharedCredits: end.credits - start.credits, remaining: end.remaining });
  }
  store?.close();
  governor?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
}
