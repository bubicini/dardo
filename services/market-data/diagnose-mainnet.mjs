// One bounded Mainnet acceptance run. The market DB stays in memory and candidate pins are read only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { utils } from "@coral-xyz/anchor";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { assert, decodeSwaps, migrationProof, TROLL, TROLL_MIGRATION } from "./wire.mjs";

const pinnedSwaps = [
  { signature: "nKQAm6ybQaZUirX4j4Af3ZVNy3vBJPrpEqTNenb8DzV2nVv6u1uwndzxCi71q8mKLBSWM4EcNwSAjxRaCMnEi3u", slot: 477343731, side: "buy" },
  { signature: "3rv5fyBZxbRQGHVB29gvevZanMAtzM9xuiB3BrX9mabpZQsYhXKkDdipaC8ucNh8VNJyFgRe2x4EbeND6Kibyb4F", slot: 477342825, side: "sell" },
  { signature: "5yfWK2wo8RxfqaLQhkFVBdMJP3KoViyqJD5TqFMnscx5HuJmMY94GXGVDnyJyyuUwD6yZqx8TiXsjoFgUVnK1uDz", slot: 477338976, side: "buy" },
];
const versionProbes = [
  "4JeUTZVEYyHzkzGmwbjFfvUrzQSxx1CDVk2c4xUVdkvY4nfJSsnMHfeLPd7EQjKNMyCo5Ksopg6nmau5y2XovUqy",
  "2Q4FYAsWMirwHx6ojTyhj1xN8GbLd8776g6rTLzEafScBKECKXi1n2gzmDPuFHMR4ruAJ6ff3u7hSFLU3d9J4Ahf",
];
const token = process.env.HELIUS_API_KEY?.trim();
const emit = (kind, detail) => console.log(JSON.stringify({ kind, ...detail }));
const safeError = error => ({
  reason: /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : "diagnostic-failed",
  rpcCode: Number.isSafeInteger(error?.rpcCode) ? error.rpcCode : undefined,
  receipt: /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(error?.receiptSignature ?? "") ? error.receiptSignature : undefined,
  slot: Number.isSafeInteger(error?.receiptSlot) ? error.receiptSlot : undefined,
  side: error?.swapSide === "buy" || error?.swapSide === "sell" ? error.swapSide : undefined,
  amounts: error?.reason === "swap-cpi-amount-mismatch" || error?.message === "swap-cpi-amount-mismatch" ? error.amountProof : undefined,
  source: String(error?.stack).match(/(?:source|wire|store|pumpswap|diagnose-mainnet)\.mjs:\d+:\d+/g)?.slice(0, 5),
});

function version(tx) {
  assert(tx?.version === "legacy" || tx?.version === 0 || tx?.version === 1, "unknown-tx-version");
  return tx.version;
}

function filteredWss(pool, governor) {
  return new Promise((resolve, reject) => {
    const lease = randomUUID();
    if (!governor.streamLease(lease)) { reject(new Error("wss-budget")); return; }
    const url = new URL("wss://mainnet.helius-rpc.com/");
    url.searchParams.set("api-key", token);
    let socket, sub, inputBytes = 0, done = false;
    const timeout = setTimeout(() => finish(new Error(sub === undefined ? "wss-ack-timeout" : "wss-notification-timeout")), 15_000);
    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      governor.releaseStream(lease);
      socket?.close();
      emit("WSS_METER", { acknowledged: sub !== undefined, inputBytes });
      if (error) reject(error);
      else resolve(result);
    }
    try { socket = new WebSocket(url); }
    catch { finish(new Error("wss-open-failed")); return; }
    socket.addEventListener("open", () => socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1,
      method: "logsSubscribe", params: [{ mentions: [pool] }, { commitment: "finalized" }] })));
    socket.addEventListener("error", () => finish(new Error("wss-transport")));
    socket.addEventListener("close", () => finish(new Error("wss-closed")));
    socket.addEventListener("message", ({ data }) => {
      if (done) return;
      try {
        assert(typeof data === "string", "invalid-wss-frame");
        const bytes = Buffer.byteLength(data);
        inputBytes += bytes;
        assert(governor.streamBytes(bytes) && bytes <= 64_000 && inputBytes <= 300_000, "wss-budget");
        const row = JSON.parse(data);
        assert(row.jsonrpc === "2.0", "invalid-wss-frame");
        if (row.id === 1) {
          assert(Number.isSafeInteger(row.result), "wss-subscription-rejected");
          sub = row.result;
          return;
        }
        assert(sub !== undefined && row.method === "logsNotification" && row.params?.subscription === sub, "invalid-wss-notification");
        const { context, value } = row.params.result;
        assert(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value?.signature) && Number.isSafeInteger(context?.slot), "invalid-wss-notification");
        finish(null, { signature: value.signature, slot: context.slot, failed: Boolean(value.err), inputBytes });
      } catch (error) { finish(error); }
    });
  });
}

async function run(rpc, governor, pins, store) {
  const engine = sourceEngine(rpc, store, compatibility(rpc, pins));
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
    }
  }
  await rpc("getGenesisHash", [], 1);
  const checked = await engine.verify();
  emit("PROGRAMS", { context: checked.context, revisions: checked.revisions });
  const market = await engine.resolve(TROLL);
  assert(market, "missing-troll-migration");
  emit("MARKET", { mint: market.mint, pool: market.pool, decimals: market.decimals, reference: market.reference });
  if (process.argv.includes("--amounts-only")) {
    const row = pinnedSwaps[2];
    await stage("EXACT_QUOTE", async () => {
      const { order, events } = await engine.inspectSwapReceipt(row, market);
      return { order, events };
    });
    await stage("RECENT_SYNC", async () => {
      const result = await engine.sync(TROLL);
      return { ...result, coverage: store.snapshot(TROLL, "5m").coverage };
    });
    if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
    return;
  }
  const seen = new Set();
  const txFor = async signature => {
    const tx = await rpc("getTransaction", [signature, { commitment: "finalized", encoding: "json", maxSupportedTransactionVersion: 1 }], 2);
    seen.add(version(tx));
    assert(tx.transaction?.signatures?.[0] === signature, "missing-finalized-receipt");
    return tx;
  };
  const rows = await rpc("getSignaturesForAddress", [market.pool, { commitment: "finalized", limit: 12 }], 2);
  let positive;
  for (const row of pinnedSwaps) await stage(`SWAP_${row.slot}`, async () => {
    const { order, events, observation } = await engine.inspectSwapReceipt(row, market);
    seen.add(version(observation));
    const event = events.find(event => event.side === row.side && event.amountProof === "spl-cpi");
    assert(event, "missing-reconciled-swap");
    positive ??= { observation, event };
    return { ...event, order, version: observation.version };
  });
  await stage("MUTATED_REAL_RECEIPT", async () => {
    assert(positive, "missing-reconciled-swap");
    const { observation, event } = positive;
    const copy = structuredClone(observation);
    const ix = copy.meta.innerInstructions.find(group => group.index === event.outer).instructions[event.inner];
    const payload = Buffer.from(utils.bytes.bs58.decode(ix.data));
    payload[16 + 56] ^= 1;
    ix.data = utils.bytes.bs58.encode(payload);
    try { decodeSwaps(copy, event.signature, market, event.order, checked.revisions[1]); }
    catch (error) {
      assert(error.message === "swap-cpi-amount-mismatch", "unexpected-negative-result");
      return { signature: event.signature, reason: error.message };
    }
    throw new Error("mutated-receipt-accepted");
  });
  await stage("FAILED_TRANSACTION", async () => {
    const row = rows.find(row => row.err);
    assert(row, "no-failed-transaction-in-bounded-sample");
    const tx = await txFor(row.signature);
    assert(tx.slot === row.slot && tx.meta?.err && decodeSwaps(tx, row.signature, market, 0).length === 0, "failed-transaction-accepted");
    return { signature: row.signature, slot: row.slot, version: tx.version, swaps: 0 };
  });
  await stage("VERSIONS", async () => {
    const migration = await txFor(TROLL_MIGRATION);
    assert(migrationProof(migration, TROLL_MIGRATION).some(proof => proof.mint === TROLL && proof.pool === market.pool), "missing-troll-migration");
    emit("MIGRATION_VERSION", { signature: TROLL_MIGRATION, slot: migration.slot, version: migration.version });
    for (const signature of versionProbes) {
      const probe = await txFor(signature);
      emit("VERSION_RECEIPT", { signature, slot: probe.slot, version: probe.version });
    }
    for (const row of rows.slice(0, 3)) {
      if (seen.size === 3) break;
      const probe = await txFor(row.signature);
      emit("VERSION_RECEIPT", { signature: row.signature, slot: probe.slot, version: probe.version });
    }
    emit("VERSIONS_OBSERVED", { versions: [...seen] });
    assert(["legacy", 0, 1].every(item => seen.has(item)), "version-absent-in-bounded-sample");
    return { versions: [...seen] };
  });
  await stage("DISCOVERY", () => engine.discover());
  await stage("INITIAL_SYNC", async () => {
    const result = await engine.sync(TROLL);
    const snapshot = store.snapshot(TROLL, "5m");
    assert(result.caughtUp && result.events > 0 && !snapshot.coverage.gap && snapshot.candles.length, "recent-coverage-incomplete");
    return { ...result, coverage: snapshot.coverage, candles: snapshot.candles.length };
  });
  await stage("BACKFILL", async () => {
    const result = await engine.backfill(TROLL);
    assert(result?.eligible && result.next !== result.before, "backfill-no-verified-progress");
    return { ...result, coverage: store.snapshot(TROLL, "5m").coverage };
  });
  await stage("WSS", () => filteredWss(market.pool, governor));
  await stage("RECONNECT_CATCH_UP", async () => {
    assert(checks.INITIAL_SYNC, "missing-sync-anchor");
    const anchor = store.get(`sync:${TROLL}`).head;
    const result = await engine.sync(TROLL);
    assert(anchor && result.caughtUp && !store.snapshot(TROLL, "5m").coverage.gap, "reconnect-coverage-incomplete");
    return { ...result, anchor, head: store.get(`sync:${TROLL}`).head };
  });
  const accepted = Object.values(checks).every(Boolean);
  emit("ACCEPTANCE", { accepted, checks });
  if (!accepted) process.exitCode = 1;
}

let governor, store, start;
try {
  assert(token && process.env.DARDO_HELIUS_BUDGET_DB, "developer-mainnet-unconfigured");
  const pins = JSON.parse(readFileSync(process.env.DARDO_SOURCE_SHADOW_PINS ?? ".dardo-data/pins.candidate.json", "utf8"));
  governor = configuredGovernor();
  start = governor.status();
  assert(start.active && start.open, "credit_budget");
  store = storeAt(":memory:");
  await run(mainnetRead(token, governor), governor, pins, store);
} catch (error) {
  emit("BLOCKED", safeError(error));
  process.exitCode = 1;
} finally {
  if (start) {
    const end = governor.status();
    emit("USAGE_ESTIMATE", { calls: end.calls - start.calls, credits: end.credits - start.credits,
      bytes: end.bytes - start.bytes, remaining: end.remaining });
  }
  store?.close();
  governor?.close();
}
