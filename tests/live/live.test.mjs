import assert from "node:assert/strict";
import test from "node:test";
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, PUMP, WSOL, canonicalPool, decodeSnapshot, migrationTime } from "../../services/live/pumpswap.mjs";
import { relayStep } from "../../services/live/relay.mjs";
import { devnetSender, helius, requireCluster } from "../../services/live/runtime.mjs";
import { liveKeeper } from "../../services/live/keeper.mjs";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { syntheticAccounts } from "./snapshot.mjs";

const base = new PublicKey("7LSsEoJGhLeZzGvDofTdNg7M3JttxQqGWNLo6vWMpump");
const canonical = canonicalPool(base);

test("official migration PDA and integer price/depth", () => {
  assert.equal(canonical.pool.toBase58(), "GseMAnNDvntR5uFePZ51yZBXzNSn7GdFPkfHwfr6d77J");
  const data = syntheticAccounts(canonical);
  const quote = decodeSnapshot(canonical, data);
  assert.equal(quote.mark, 10n ** 18n);
  assert.equal(quote.depth, 50_004_500_000n);
  data[1].data[44] = 6;
  assert.equal(decodeSnapshot(canonical, data).mark, 10n ** 15n);
});

test("refuses invalid discriminators, owners, reserves, features and disabled markets", () => {
  for (const mutate of [
    a => { a[0].owner = PUMP; }, a => { a[0].data[0] ^= 1; }, a => { a[0].data[9] = 1; },
    a => { a[0].data[245] = 1; }, a => { a[1].data[46] = 1; },
    a => { a[3].data[32] ^= 1; }, a => { a[4].lamports = 1; },
    a => { a[4].data.writeBigUInt64LE(0n, 64); }, a => { a[5].data[56] = 8; },
  ]) {
    const data = syntheticAccounts(canonical);
    mutate(data);
    assert.throws(() => decodeSnapshot(canonical, data));
  }
});

test("legacy and v2 migration prove exact SOL pair, AMM and new canonical account, including CPI", () => {
  for (const layout of [{tag:"9beae792ec9ea21e",pool:9,amm:8,quote:14},{tag:"bbcb121fceedfe29",pool:10,amm:9,quote:3}]) {
    for(const inner of [false,true]){
      const keys=new Map([[0,PUMP],[3,base],[layout.pool+1,canonical.pool],[layout.amm+1,AMM],[layout.quote+1,WSOL]]);
      const indices=Array.from({length:15},(_,i)=>i+1),data=Buffer.from(layout.tag,"hex");
      const tx={blockTime:100,meta:{err:null,preBalances:Array(16).fill(0),postBalances:Array(16).fill(1),
        innerInstructions:inner?[{index:0,instructions:[{programIdIndex:0,accounts:indices,data:utils.bytes.bs58.encode(data)}]}]:[]},
        transaction:{message:{getAccountKeys:()=>keys,compiledInstructions:inner?[]:[{programIdIndex:0,accountKeyIndexes:indices,data}]}}};
      assert.equal(migrationTime(tx,canonical),100n);
      for(const [index,bad] of [[layout.quote+1,base],[layout.amm+1,PUMP],[layout.pool+1,WSOL]]){
        const old=keys.get(index);keys.set(index,bad);assert.throws(()=>migrationTime(tx,canonical),/migration-proof/);keys.set(index,old);
      }
      tx.meta.preBalances[layout.pool+1]=1;assert.throws(()=>migrationTime(tx,canonical),/migration-proof/);
      tx.meta.preBalances[layout.pool+1]=0;tx.meta.err={InstructionError:[0,"Custom"]};assert.throws(()=>migrationTime(tx,canonical),/invalid-migration/);
    }
  }
});

test("relay consumes a coherent snapshot, then rejects repeats and stale source time", async () => {
  let now = 101n, stamp = 100, sourceSlot = 12;
  const fakeFeed = { sourceSlot: 11n, latest: { timestamp: 95n, sequence: 7n, markLo: 10n ** 18n, markHi: 0n } };
  const capture = [];
  const step = () => relayStep({
    expected: canonical, createdAt: 80n, readFeed: async () => fakeFeed, readClock: async () => now,
    sleep: async () => {},
    reader: {
      snapshot: async (keys, min) => { assert.equal(keys.length, 6); assert.equal(min, Number(fakeFeed.sourceSlot));
        return { context: { slot: sourceSlot }, value: syntheticAccounts(canonical) }; },
      blockTime: async slot => { assert.equal(slot, sourceSlot); return stamp; },
    },
    publish: async payload => { assert.ok(payload.sourceProgram.equals(AMM)); capture.push(payload); },
  });
  assert.equal(await step(), true);
  assert.equal(capture[0].sequence, 8n);
  fakeFeed.sourceSlot = 12n;
  assert.equal(await step(), false);
  now = 130n; sourceSlot++;
  assert.equal(await step(), false);
  stamp = 131;
  assert.equal(await step(), false);
  assert.equal(capture.length, 1);
});

test("Devnet sender refuses Mainnet and wrong genesis before using a signer", async () => {
  const mainnet = helius("mainnet", "test-only");
  await assert.rejects(devnetSender(mainnet, null), /Devnet required/);
  await assert.rejects(requireCluster({ genesis: mainnet.genesis, connection: { getGenesisHash: async () => "wrong" } }), /genesis/);
});

test("keeper reconciles the cursor and fails closed on unobserved history", async () => {
  const client = dardoInstructions({});
  let rows = [{ signature: "first", slot: 5, err: null }];
  const seen = [];
  const watcher = liveKeeper(client, {
    getSignaturesForAddress: async (_, query) => { seen.push(query.until); return rows; },
    getTransaction: async () => ({ meta: { logMessages: [] } }),
  }, canonical.pool, base, { submit: () => assert.fail("unexpected submit") });
  await watcher.tick(0);
  rows = [];
  await watcher.tick(5000);
  assert.deepEqual(seen, [undefined, "first"]);
  rows = Array(24).fill({ signature: "unread", slot: 6 });
  await assert.rejects(watcher.tick(10_000), /history window/);
});

test("uses signed virtual reserves for spot and excludes accrued fees from physical depth", () => {
  const data = syntheticAccounts(canonical);
  const pool = data[0].data;
  pool.writeBigUInt64LE((1n << 64n) - 1_000_000_000_000n, 245);
  pool.writeBigInt64LE(-1n, 253);
  pool.writeBigUInt64LE(1_250_000_000_000n, 271);
  pool.writeBigUInt64LE(750_000_000_000n, 279);
  const decoded = decodeSnapshot(canonical, data);
  assert.equal(decoded.mark, 9_205_000_000_000n * 10n ** 18n / 10_205_000_000_000n);
  assert.equal(decoded.depth, 8_205_000_000_000n * 49n / 10_000n);
});

test("websocket reconnects and resubscribes after disconnect", async () => {
  const { listen } = await import("../../services/live/runtime.mjs");
  const original = globalThis.WebSocket;
  const instances = [];
  const states = [];
  class FakeSocket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    constructor() { super(); instances.push(this); }
    send(data) { this.request = JSON.parse(data); }
    close() { this.dispatchEvent(new Event("close")); }
  }
  globalThis.WebSocket = FakeSocket;
  const stop = listen("wss://example.test", { method: "slotSubscribe" }, () => {}, open => states.push(open));
  try {
    instances[0].dispatchEvent(new Event("open"));
    instances[0].dispatchEvent(new MessageEvent("message", { data: '{"id":1,"result":2}' }));
    instances[0].close();
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert.equal(instances.length, 2);
    instances[1].dispatchEvent(new Event("open"));
    assert.equal(instances[1].request.method, "slotSubscribe");
    assert.deepEqual(states, [true, false]);
  } finally { stop(); globalThis.WebSocket = original; }
});

test("discovery stops after a bounded history scan when migration proof is missing", async () => {
  const { discover } = await import("../../services/live/relay.mjs");
  let calls = 0;
  const reader = { signatures: async (key, params) => {
    assert.ok(key.equals(canonical.pool));
    assert.equal(params.limit, 32);
    calls++;
    return Array.from({ length: 32 }, (_, index) => ({ signature: `candidate-${calls}-${index}` }));
  } };
  await assert.rejects(discover(reader, base), /confirmed Pump migrate/);
  assert.equal(calls, 3);
});


test("IDL fee offsets: both accrued fields are independent of fee-mode booleans", () => {
  const data = syntheticAccounts(canonical);
  data[0].data.writeBigUInt64LE(123_456_789n, 271);
  data[0].data.writeBigUInt64LE(987_654_321n, 279);
  const decoded = decodeSnapshot(canonical, data);
  assert.equal(decoded.mark, 10n ** 18n);
  assert.equal(decoded.depth, (10_205_000_000_000n - 1_111_111_110n) * 49n / 10_000n);
  // Real fee modes remain unsupported; fee bytes must not be interpreted as flags.
  for (const offset of [269, 270, 287]) {
    const invalid = syntheticAccounts(canonical);
    invalid[0].data[offset] = 1;
    assert.throws(() => decodeSnapshot(canonical, invalid), /unsupported-pool-(mode|layout)/);
  }
  // Preserve conservative rejection of genuinely unbacked reserves.
  data[0].data.writeBigUInt64LE(10_205_000_000_000n, 279);
  assert.throws(() => decodeSnapshot(canonical, data), /unbacked-quote-reserve/);
});


test("faster relay polling preserves genuine five-to-ten-second sample gaps under timestamp jitter", async () => {
  const { RELAY_POLL_MS } = await import("../../services/live/relay.mjs");
  assert.equal(RELAY_POLL_MS, 2000);
  const feed = { sourceSlot: 0n, latest: { timestamp: 0n, sequence: 0n, markLo: 0n, markHi: 0n } };
  let timestamp, slot, now;
  const published = [], reports = [];
  const step = () => relayStep({
    expected: canonical, createdAt: 1n, readFeed: async () => feed, readClock: async () => now,
    reader: {
      snapshot: async (_, min) => {
        assert.equal(min, Number(feed.sourceSlot));
        return { context: { slot }, value: syntheticAccounts(canonical) };
      },
      blockTime: async () => timestamp,
    },
    report: details => reports.push(details),
    publish: async observation => {
      assert.equal(observation.timestamp, BigInt(timestamp));
      published.push(observation.timestamp);
      feed.sourceSlot = observation.sourceSlot;
      feed.latest = { timestamp: observation.timestamp, sequence: observation.sequence,
        markLo: observation.mark, markHi: 0n };
    },
  });
  // Deterministic source clock jitter; confirmed timestamps are never fabricated.
  for (let elapsed=0; elapsed<=330; elapsed+=RELAY_POLL_MS/1000) {
    now=BigInt(100+elapsed);
    timestamp=Number(now)-((elapsed/2)%3===1 ? 1 : 0);
    slot=1000+elapsed;
    await step();
  }
  assert.ok(published.at(-1)-published[0]>=300n);
  assert.ok(published.slice(1).every((stamp,i)=>stamp-published[i]>=5n && stamp-published[i]<=10n));
  assert.ok(reports.some(row=>row.reason==="minimum-cadence"));
  assert.ok(reports.filter(row=>row.reason==="publish").every(row=>row.sourceAgeSeconds>=0 && row.sourceAgeSeconds<=15));
});

test("oracle skip reasons preserve freshness, monotonicity and genuine recovery after a gap", async () => {
  const { observationReason, nextObservation } = await import("../../services/live/relay.mjs");
  const feed={ sourceSlot:10n, latest:{ timestamp:100n, sequence:7n, markLo:10n**18n, markHi:0n } };
  const sample={ timestamp:105n, sourceSlot:11n, mark:10n**18n, depth:50_000_000_000n };
  for (const [row, now, reason] of [
    [{...sample,timestamp:104n},105n,"minimum-cadence"],
    [{...sample,sourceSlot:10n},105n,"source-slot-not-advanced"],
    [sample,104n,"source-ahead-of-devnet"],
    [sample,121n,"source-stale"],
  ]) {
    assert.equal(observationReason(feed,row,now,1n),reason);
    assert.equal(nextObservation(feed,row,now,1n,canonical.pool),null);
  }
  // A genuine late observation is permitted; the on-chain ring resets and warms up.
  const recovery={...sample,timestamp:120n};
  assert.equal(nextObservation(feed,recovery,120n,1n,canonical.pool).timestamp,120n);
});


test("retains the authentic Mainnet snapshot while Devnet clock catches up", async () => {
  const feed = { sourceSlot: 10n, latest: { timestamp: 100n, sequence: 7n, markLo: 10n**18n, markHi: 0n } };
  let now = 104n, snapshots = 0, reads = 0, waits = 0;
  const payloads = [], reports = [];
  const step = () => relayStep({
    expected: canonical, createdAt: 1n,
    readFeed: async () => { reads++; return feed; },
    readClock: async () => now,
    reader: {
      snapshot: async () => { snapshots++; return { context: { slot: 11 }, value: syntheticAccounts(canonical) }; },
      blockTime: async () => 105,
    },
    sleep: async ms => { assert.equal(ms, 500); waits++; now = 105n; },
    report: row => reports.push(row),
    publish: async payload => payloads.push(payload),
  });
  assert.equal(await step(), true);
  assert.equal(snapshots, 1);
  assert.equal(reads, 2);
  assert.equal(waits, 1);
  assert.equal(payloads[0].timestamp, 105n);
  assert.equal(payloads[0].sourceSlot, 11n);
  assert.equal(payloads[0].sequence, 8n);
  assert.equal(reports[0].clockWaits, 1);
  assert.equal(reports[0].sourceAgeSeconds, 0);
});

test("bounded clock recovery refuses persistent future samples, stale data and advanced feed", async () => {
  for (const scenario of ["future", "stale", "advanced"]) {
    const feed = { sourceSlot: 10n, latest: { timestamp: 100n, sequence: 7n, markLo: 10n**18n, markHi: 0n } };
    let now = 104n, waits = 0;
    const reports = [];
    assert.equal(await relayStep({
      expected: canonical, createdAt: 1n, readFeed: async () => feed, readClock: async () => now,
      reader: {
        snapshot: async () => ({ context: { slot: 11 }, value: syntheticAccounts(canonical) }),
        blockTime: async () => 105,
      },
      sleep: async () => {
        waits++;
        if (scenario === "stale") now = 121n;
        if (scenario === "advanced") {
          now = 105n;
          feed.sourceSlot = 11n;
          feed.latest.timestamp = 105n;
          feed.latest.sequence = 8n;
        }
      },
      report: row => reports.push(row),
      publish: async () => assert.fail("invalid retained sample must not publish"),
    }), false);
    assert.equal(waits, scenario === "future" ? 4 : 1);
    assert.equal(reports[0].reason, {
      future:"source-ahead-of-devnet",stale:"source-stale",advanced:"source-slot-not-advanced",
    }[scenario]);
  }
});
