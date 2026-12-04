import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, PUMP, TOKEN, WSOL, canonicalPool } from "../../services/live/pumpswap.mjs";
import { decodeSwaps, IDL_REVISION, INTERVALS, migrationProof, TROLL, TROLL_MIGRATION } from "../../services/market-data/wire.mjs";
import { storeAt } from "../../services/market-data/store.mjs";
import { governorAt } from "../../services/market-data/governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "../../services/market-data/source.mjs";

const key = byte => new PublicKey(Buffer.alloc(32, byte));
const tag = name => createHash("sha256").update(name).digest().subarray(0, 8);
const expected = canonicalPool(new PublicKey(TROLL));
const market = { mint: TROLL, pool: String(expected.pool), name: "Troll", symbol: "TROLL", decimals: 6 };
const signer = key(63);
const authority = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], AMM)[0];
const now = 1_796_400_000;
const second = utils.bytes.bs58.encode(Buffer.alloc(64, 2));
const third = utils.bytes.bs58.encode(Buffer.alloc(64, 3));
const observedAmm = { program: String(AMM), idl: IDL_REVISION, slot: 471854493,
  payloadSha: "c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722" };
const userBase = key(64), userQuote = key(65), feeVault = key(66);

function receipt({ swaps = ["buy", "sell"], nested = false, multi = false, mutate, extra = 0, variant = "buy" } = {}) {
  const accountKeys = [];
  const index = address => {
    const name = String(address);
    if (!accountKeys.includes(name)) accountKeys.push(name);
    return accountKeys.indexOf(name);
  };
  const ix = (program, addresses, bytes, stackHeight) => ({ programIdIndex: index(program), accounts: addresses.map(index),
    data: utils.bytes.bs58.encode(bytes), stackHeight });
  const swap = (side, depth) => {
    const accounts = Array(15).fill(signer);
    Object.assign(accounts, { 0: expected.pool, 3: expected.base, 4: WSOL, 5: userBase, 6: userQuote,
      7: expected.baseVault, 8: expected.quoteVault, 11: TOKEN, 12: TOKEN });
    return ix(AMM, accounts, tag(`global:${side === "buy" ? variant : side}`), depth);
  };
  const event = (side, depth) => {
    const instruction = Buffer.from(multi ? "multi_hop_swap" : side === "buy" ? variant : side);
    const data = Buffer.alloc(side === "buy" ? 397 + instruction.length : 352);
    data.writeBigUInt64LE(2_000_000n, 8);
    data.writeBigUInt64LE(side === "buy" ? (mutate === "gross" ? 2001n : 2000n) : 1800n, 56);
    data.writeBigUInt64LE(mutate === "fee-bps" ? 1n : 20n, 64);
    data.writeBigUInt64LE(4n, 72);
    data.writeBigUInt64LE(side === "buy" ? 2004n : 1796n, 96);
    data.writeBigUInt64LE(side === "buy" ? 2011n : 1789n, 104);
    data.set(expected.pool.toBuffer(), 112);
    data.set(signer.toBuffer(), 144);
    data.set(userBase.toBuffer(), 176);
    data.set(userQuote.toBuffer(), 208);
    if (side === "buy") { data.writeUInt32LE(instruction.length, 393); data.set(instruction, 397); }
    return ix(AMM, [mutate === "authority" ? signer : authority], Buffer.concat([Buffer.from("e445a52e51cb9a1d", "hex"),
      tag(side === "buy" ? "event:BuyEvent" : "event:SellEvent"), data, Buffer.alloc(mutate === "layout" ? 1 : extra, 0x5a)]), depth);
  };
  const calls = (side, depth) => {
    if (!extra || mutate === "missing-cpi") return [];
    const move = (from, to, signer, mint, amount) => {
      const checked = mint.equals(expected.base);
      const bytes = Buffer.alloc(checked ? 10 : 9);
      bytes[0] = checked ? 12 : 3;
      bytes.writeBigUInt64LE(amount, 1);
      if (checked) bytes[9] = mutate === "decimals" ? 7 : 6;
      return ix(TOKEN, checked ? [from, mint, to, signer] : [from, to, signer], bytes, mutate === "ambiguous" ? null : depth);
    };
    const transfers = side === "buy" ? [move(expected.baseVault, userBase, expected.pool, expected.base, 2_000_000n),
      move(userQuote, expected.quoteVault, signer, WSOL, mutate === "quote-cpi" ? 2003n : 2004n), move(userQuote, feeVault, signer, WSOL, 7n)] :
      [move(userBase, expected.baseVault, signer, expected.base, 2_000_000n),
        move(expected.quoteVault, userQuote, expected.pool, WSOL, 1789n), move(expected.quoteVault, feeVault, expected.pool, WSOL, 7n)];
    if (mutate === "nested-cpi") transfers.push(ix(key(91), [], Buffer.of(0), depth),
      { ...move(expected.quoteVault, feeVault, expected.pool, WSOL, 6n), stackHeight: depth + 1 });
    return transfers;
  };
  const instructions = [], innerInstructions = [];
  if (multi) {
    const accounts = [...Array(16).fill(signer), expected.base, WSOL, expected.pool, expected.baseVault, expected.quoteVault];
    instructions.push(ix(AMM, accounts, tag("global:multi_hop_swap"), 1));
    innerInstructions.push({ index: 0, instructions: swaps.map(side => event(side, 2)) });
  } else if (nested) {
    instructions.push(ix(key(99), [], Buffer.alloc(0), 1));
    innerInstructions.push({ index: 0, instructions: swaps.flatMap(side => [swap(side, 2), ...calls(side, 3), event(side, 3)]) });
  } else for (const side of swaps) {
    innerInstructions.push({ index: instructions.length, instructions: [...calls(side, 2), event(side, mutate === "stack" ? null : 2)] });
    instructions.push(swap(side, 1));
  }
  return { slot: extra ? observedAmm.slot + 1 : 96, blockTime: now - 1, meta: { err: null, innerInstructions },
    transaction: { signatures: [second], message: { accountKeys, instructions } } };
}

function migration(signature = TROLL_MIGRATION, mint = TROLL) {
  const accounts = Array(15).fill(String(signer));
  Object.assign(accounts, { 2: mint, 8: String(AMM), 9: String(canonicalPool(new PublicKey(mint)).pool), 14: String(WSOL) });
  const keys = [String(PUMP), ...accounts];
  const preBalances = keys.map(() => 0);
  const postBalances = [...preBalances];
  postBalances[10] = 1_000_000;
  return { slot: 20, blockTime: now - 5000, meta: { err: null, innerInstructions: [], preBalances, postBalances }, transaction: {
    signatures: [signature], message: { accountKeys: keys, instructions: [
      { programIdIndex: 0, accounts: accounts.map((_, i) => i + 1), data: utils.bytes.bs58.encode(tag("global:migrate")) },
    ] },
  } };
}

function directory(t) {
  const folder = mkdtempSync(join(tmpdir(), "dardo-native-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("official PumpSwap layout authenticates outer, inner and multihop events independently", () => {
  for (const options of [{}, { nested: true }, { multi: true }]) {
    const events = decodeSwaps(receipt(options), second, market, 5);
    assert.deepEqual(events.map(({ side, price, quote }) => [side, price, quote]), [
      ["buy", "1000000000000", "2000"], ["sell", "900000000000", "1800"],
    ]);
    assert.equal(new Set(events.map(event => `${event.outer}:${event.inner}`)).size, 2);
  }
  for (const [mutate, message] of [["authority", /unmatched/], ["layout", /unsupported-event-layout/], ["stack", /stack-height/]])
    assert.throws(() => decodeSwaps(receipt({ mutate }), second, market, 0), message);
  assert.throws(() => decodeSwaps(receipt(), third, market, 0), /invalid-swap-receipt/);
  assert.throws(() => decodeSwaps(receipt(), second, { ...market, pool: String(signer) }, 0), /noncanonical-market/);
  const v1 = receipt({ nested: true });
  v1.version = 1;
  v1.transaction.message.transactionConfig = { computeUnitLimit: 200000, heapSize: null, loadedAccountsDataSizeLimit: null, priorityFee: null };
  assert.deepEqual(decodeSwaps(v1, second, market, 5).map(event => event.side), ["buy", "sell"]);
  assert.throws(() => decodeSwaps({ ...v1, version: 2 }, second, market, 5), /unsupported-transaction-version/);
  v1.meta.loadedAddresses = { writable: [String(feeVault)], readonly: [] };
  assert.throws(() => decodeSwaps(v1, second, market, 5), /unsupported-transaction-lookup/);
  const failed = receipt(); failed.meta.err = { InstructionError: [0, 1] };
  assert.deepEqual(decodeSwaps(failed, second, market, 0), []);
});

test("89-byte PumpSwap events require matching per-invocation SPL transfers on the observed revision", () => {
  for (const version of ["legacy", 0, 1]) {
    const tx = receipt({ extra: 89, nested: version !== "legacy", variant: "buy_exact_quote_in" });
    tx.version = version;
    if (version === 0) tx.meta.loadedAddresses = { writable: tx.transaction.message.accountKeys.splice(-2), readonly: [] };
    const events = decodeSwaps(tx, second, market, 9, observedAmm);
    assert.deepEqual(events.map(row => [row.side, row.base, row.quote, row.price, row.amountProof, row.order]), [
      ["buy", "2000000", "2000", "1000000000000", "spl-cpi", 9], ["sell", "2000000", "1800", "900000000000", "spl-cpi", 9],
    ]);
  }
  for (const mutate of ["gross", "fee-bps", "quote-cpi", "missing-cpi"]) {
    assert.throws(() => decodeSwaps(receipt({ extra: 89, mutate, nested: true }), second, market, 0, observedAmm), /swap-cpi-amount-mismatch/);
  }
  assert.throws(() => decodeSwaps(receipt({ extra: 89, mutate: "decimals" }), second, market, 0, observedAmm), /swap-cpi-mint-mismatch/);
  assert.throws(() => decodeSwaps(receipt({ extra: 89, mutate: "ambiguous" }), second, market, 0, observedAmm), /ambiguous-swap-cpi/);
  assert.throws(() => decodeSwaps(receipt({ extra: 89, mutate: "nested-cpi" }), second, market, 0, observedAmm), /ambiguous-swap-cpi/);
  for (const [tx, pin] of [[receipt({ extra: 89 }), null], [receipt({ extra: 89 }), { ...observedAmm, payloadSha: "0".repeat(64) }],
    [receipt({ extra: 88 }), observedAmm], [receipt({ extra: 90 }), observedAmm], [receipt({ extra: 89, multi: true }), observedAmm],
    [{ ...receipt({ extra: 89 }), slot: observedAmm.slot - 1 }, observedAmm]]) {
    assert.throws(() => decodeSwaps(tx, second, market, 0, pin), /unsupported-event-layout/);
  }
});

test("canonical native migration proof rejects non-SOL and pre-existing pools", () => {
  const good = migration();
  assert.equal(migrationProof(good, TROLL_MIGRATION)[0].pool, market.pool);
  good.meta.preBalances[10] = 1;
  assert.deepEqual(migrationProof(good, TROLL_MIGRATION), []);
  good.meta.preBalances[10] = 0;
  good.transaction.message.accountKeys[15] = String(signer);
  assert.deepEqual(migrationProof(good, TROLL_MIGRATION), []);
});

test("SQLite persists duplicate and out-of-order events, all intervals, cursor and gap status", t => {
  const path = join(directory(t), "market.sqlite");
  let store = storeAt(path);
  store.register(market);
  const [buy, sell] = decodeSwaps(receipt(), second, market, 5);
  const later = { ...buy, slot: 101, signature: third, time: now + 65, price: "1100000000000" };
  const coverage = { since: now - 120, through: now + 70, gap: true, verifiedAt: now * 1000 };
  store.apply(market.mint, [later, sell, buy, sell], coverage, { head: third });
  store.close();
  store = storeAt(path);
  t.after(() => store.close());
  assert.deepEqual(store.search("tRoLl"), [market]);
  assert.deepEqual(store.search(TROLL), [market]);
  assert.equal(store.get(`sync:${TROLL}`).head, third);
  const snapshot = store.snapshot(TROLL, "1m", now * 1000);
  assert.equal(snapshot.state, "partial");
  assert.equal(snapshot.metrics, null);
  assert.deepEqual({ ...snapshot.candles[0] }, { time: now - 60, open: buy.price, high: buy.price, low: sell.price,
    close: sell.price, quote: "3800", trades: 2 });
  assert.equal(snapshot.candles.length, 2);
  for (const timeframe of Object.keys(INTERVALS)) {
    const rows = store.snapshot(TROLL, timeframe, now * 1000).candles;
    assert.equal(rows.reduce((sum, row) => sum + row.trades, 0), 3);
    assert.ok(rows.every(row => row.time % INTERVALS[timeframe] === 0));
  }
  assert.equal(store.snapshot(TROLL, "1m", now * 1000 + 46_000).state, "stale");
  store.apply(TROLL, [], { ...coverage, since: null, gap: false }, { head: third });
  assert.equal(store.snapshot(TROLL, "1m", now * 1000).metrics, null);
});

function fixtureAccounts(expectedPool = expected) {
  const pool = Buffer.alloc(243);
  pool.set(Buffer.from([241,154,109,4,17,177,109,188])); pool[8] = expectedPool.bump;
  for (const [offset, address] of [[11, expectedPool.creator], [43, expectedPool.base], [75, WSOL], [139, expectedPool.baseVault], [171, expectedPool.quoteVault]])
    pool.set(address.toBuffer(), offset);
  pool.writeBigUInt64LE(999_000n, 203);
  const mint = decimals => { const data = Buffer.alloc(82); data[44] = decimals; data[45] = 1; return data; };
  const vault = (address, amount, native) => {
    const data = Buffer.alloc(165); data.set(address.toBuffer()); data.set(expectedPool.pool.toBuffer(), 32);
    data.writeBigUInt64LE(amount, 64); data[108] = 1; data[109] = Number(native);
    return data;
  };
  const config = Buffer.alloc(57); config.set(Buffer.from([149,8,156,202,160,252,176,217]));
  const raw = (owner, data, lamports = 1) => ({ owner: String(owner), data: [data.toString("base64"), "base64"], lamports, executable: false });
  return [raw(AMM, pool), raw(TOKEN, mint(6)), raw(TOKEN, mint(9)), raw(TOKEN, vault(expectedPool.base, 900_000_000n, false)),
    raw(TOKEN, vault(WSOL, 9_000_000_000n, true), 9_001_000_000), raw(AMM, config), null];
}

test("bounded discovery, finalized cursor recovery and source outages preserve last verified rows", async t => {
  const store = storeAt(join(directory(t), "market.sqlite"));
  t.after(() => store.close());
  const snapshot = receipt();
  const global = Buffer.alloc(145);
  global.set(Buffer.from([167,232,232,177,200,108,114,127])); global.set(signer.toBuffer(), 113);
  const firstRow = { signature: second, slot: 96, blockTime: now - 1, err: null };
  const older = utils.bytes.bs58.encode(Buffer.alloc(64, 4));
  let fail = false;
  let history = [firstRow];
  const rpc = async (method, [address, options]) => {
    if (method === "getSlot") return 100;
    if (method === "getBlockTime") return now;
    if (method === "getBlock") {
      assert.equal(options.maxSupportedTransactionVersion, 1);
      return { signatures: [older, third, second] };
    }
    if (method === "getMultipleAccounts") return { context: { slot: 100 }, value: fixtureAccounts() };
    if (method === "getAccountInfo") return { value: { owner: String(PUMP), executable: false, data: [global.toString("base64"), "base64"] } };
    if (method === "getSignaturesForAddress") {
      if (fail) throw new Error("provider-503");
      assert.equal(options.limit, 12);
      if (address === String(signer)) return [{ signature: TROLL_MIGRATION, slot: 20, blockTime: now - 5000 }];
      return options.before === second ? [{ signature: older, slot: 95, blockTime: now - 90 }] : history;
    }
    if (method === "getTransaction") {
      assert.equal(options.maxSupportedTransactionVersion, 1);
      if (address === TROLL_MIGRATION) return migration();
      if (address === second) return snapshot;
      if (address === older) return { ...snapshot, slot: 95, blockTime: now - 90, transaction: { ...snapshot.transaction, signatures: [older] } };
      return { ...snapshot, slot: 97, blockTime: now, transaction: { ...snapshot.transaction, signatures: [third] } };
    }
    assert.fail(`Unexpected ${method}`);
  };
  const guard = { check: async () => ({ checkedAt: Date.now(), context: 95, revisions: [{ slot: 1 }, { slot: 80 }] }) };
  const source = sourceEngine(rpc, store, guard);
  assert.equal((await source.discover()).cursor, TROLL_MIGRATION);
  assert.equal((await source.resolve(TROLL)).reference.quote, "9000000000");
  assert.deepEqual(await source.sync(TROLL), { events: 2, caughtUp: true });
  fail = true;
  await assert.rejects(source.sync(TROLL), /provider-503/);
  const stale = store.snapshot(TROLL, "5m");
  assert.equal(stale.state, "stale");
  assert.equal(stale.candles.flatMap(row => row.trades).reduce((sum, count) => sum + count), 2);
  fail = false;
  history = [{ signature: third, slot: 97, blockTime: now, err: null }, firstRow];
  assert.deepEqual(await source.sync(TROLL), { events: 2, caughtUp: true });
  assert.equal(store.get(`sync:${TROLL}`).head, third);
  assert.equal(store.snapshot(TROLL, "5m").state, "live");
  const inspected = await source.inspectSwapReceipt(firstRow, market);
  assert.equal(inspected.order, 2);
  assert.deepEqual(await source.backfill(TROLL), { before: second, next: older, rows: 1, eligible: 1, events: 2, finished: true });
  assert.equal(store.snapshot(TROLL, "5m").coverage.since, now - 89);
});

test("ProgramData fingerprint is pinned once and changed deployment slots quarantine the source", async () => {
  const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const pd = [PUMP, AMM].map(id => PublicKey.findProgramAddressSync([id.toBuffer()], loader)[0]);
  const payload = Buffer.from([0x7f, 69, 76, 70, 11]);
  let changed = false, downloads = 0;
  const headers = () => pd.map((_, index) => {
    const data = Buffer.alloc(45); data.writeUInt32LE(3); data.writeBigUInt64LE(BigInt(20 + index + (changed ? 2 : 0)), 4);
    data[12] = 1; data.set(signer.toBuffer(), 13); return data;
  });
  const pack = (data, executable) => ({ owner: String(loader), data: [data.toString("base64"), "base64"], executable });
  const rpc = async (method, [address]) => {
    if (method === "getMultipleAccounts") return { context: { slot: 100 }, value: [
      ...pd.map(id => pack(Buffer.concat([Buffer.of(2, 0, 0, 0), id.toBuffer()]), true)),
      ...headers().map(data => pack(data, false)),
    ] };
    downloads++;
    const header = headers()[pd.findIndex(id => String(id) === address)];
    return { context: { slot: 100 }, value: pack(Buffer.concat([header, payload]), false) };
  };
  const capture = await compatibility(rpc).fingerprint();
  const pins = Object.fromEntries(capture.revisions.map(row => [row.program, row]));
  assert.equal(pins[String(AMM)].idl, IDL_REVISION);
  const guard = compatibility(rpc, pins);
  await guard.check();
  await guard.check();
  assert.equal(downloads, 4);
  changed = true;
  await assert.rejects(guard.check(), /unapproved-program-revision/);
  assert.equal(downloads, 4);
});

test("large ProgramData fingerprints use bounded slices including padding and reject a mid-read upgrade", async () => {
  const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const pd = [PUMP, AMM].map(id => PublicKey.findProgramAddressSync([id.toBuffer()], loader)[0]);
  const payload = Buffer.alloc(7 * 1024 * 1024 + 19);
  payload.set([0x7f, 69, 76, 70, 11]);
  payload[payload.length - 2] = 13;
  const expectedHash = createHash("sha256").update(payload).digest("hex");
  let revision = 20, chunks = 0, changeDuringRead = false;
  const header = () => {
    const b = Buffer.alloc(45);
    b.writeUInt32LE(3); b.writeBigUInt64LE(BigInt(revision), 4);
    b[12] = 1; b.set(signer.toBuffer(), 13); return b;
  };
  const pack = (data, executable, space) => ({
    owner: String(loader), data: [data.toString("base64"), "base64"], executable, space,
  });
  const rpc = async (method, [address, options]) => {
    if (method === "getMultipleAccounts") return { context: { slot: 100 }, value: [
      ...pd.map(id => pack(Buffer.concat([Buffer.of(2, 0, 0, 0), id.toBuffer()]), true, 36)),
      ...pd.map(() => pack(header(), false, 45 + payload.length)),
    ] };
    assert.equal(method, "getAccountInfo");
    assert.ok(pd.some(id => String(id) === address));
    const { offset, length } = options.dataSlice;
    assert.ok(length <= 2 * 1024 * 1024);
    const bytes = Buffer.concat([header(), payload]).subarray(offset, offset + length);
    chunks++;
    if (changeDuringRead && offset > 0) { revision++; changeDuringRead = false; }
    return { context: { slot: 100 }, value: pack(bytes, false, 45 + payload.length) };
  };
  const capture = await compatibility(rpc).fingerprint();
  assert.equal(chunks, 8);
  assert.ok(capture.revisions.every(row => row.payloadSha === expectedHash));
  const pins = Object.fromEntries(capture.revisions.map(row => [row.program, row]));
  const guard = compatibility(rpc, pins);
  await guard.check();
  assert.equal(chunks, 16);
  await guard.check();
  assert.equal(chunks, 16);
  changeDuringRead = true;
  await assert.rejects(compatibility(rpc).fingerprint(), /source-elf-changed/);
});

test("shared persisted budget reserves critical capacity and Mainnet retries are bounded", async t => {
  const folder = directory(t);
  let time = Date.now();
  const cycle = { start: time - 8000, end: time + 8_000_000, baseline: 48_758, ceiling: 10_000_000 };
  const path = join(folder, "usage.sqlite");
  const a = governorAt(path, cycle, () => time);
  const b = governorAt(path, cycle, () => time);
  t.after(() => { a.close(); b.close(); });
  for (let i = 0; i < 32; i++) assert.equal((i % 2 ? a : b).take("getSlot", [], 2), null);
  assert.equal(a.take("getSlot", [], 4), "rate_budget");
  for (let i = 0; i < 4; i++) assert.equal(b.take("sendTransaction", [], 1), null);
  assert.equal(a.take("sendTransaction", [], 1), "rate_budget");
  for (let i = 0; i < 4; i++) assert.equal(a.take("getSlot", [], 1), null);
  assert.equal(a.take("getSlot", [], 1), "rate_budget");
  assert.equal(a.status().calls, 40);
  time += 1001;
  for (let i = 0; i < 20; i++) assert.equal(a.take("getProgramAccounts", [], 1), null);
  assert.equal(b.take("getProgramAccounts", [], 1), "rate_budget");
  for (let i = 0; i < 8; i++) assert.equal(b.take("getAsset", [], 1), null);
  assert.equal(a.take("getAsset", [], 1), "rate_budget");
  assert.equal(b.streamLease("native"), true);
  assert.equal(a.streamBytes(125_000), true);
  assert.equal(b.status().bytes, 125_000);
  const reopened = governorAt(path, cycle, () => time);
  assert.equal(reopened.status().calls, 68);
  assert.equal(reopened.status().credits, 323);
  reopened.close();
  let calls = 0;
  const rpc = mainnetRead("fixture", a, async (_url, request) => {
    calls++;
    const { id, method } = JSON.parse(request.body);
    if (method === "getGenesisHash") return Response.json({ jsonrpc: "2.0", id, result: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" });
    return new Response(null, { status: 429, headers: { "Retry-After": "2" } });
  });
  await assert.rejects(rpc("sendTransaction"), /mainnet-read-only/);
  await rpc("getGenesisHash");
  const shared = await Promise.allSettled([rpc("getSlot"), rpc("getSlot")]);
  assert.ok(shared.every(result => /http-429/.test(result.reason.message)));
  await assert.rejects(rpc("getSlot"), /rpc-circuit-open/);
  assert.equal(calls, 2);
  const provider = a.reconcile(9_970_000, time);
  assert.equal(provider.warning, 95);
  assert.equal(b.status().open, false);
  assert.equal(b.take("getSignaturesForAddress", [], 4), "credit_budget");
  assert.equal(b.take("getSlot", [], 0), null);
  assert.throws(() => a.reconcile(10_000_000, time), /Stale Helius usage/);
});

test("discovery quarantines a verified incompatible mint and preserves the cursor on incomplete RPC data", async t => {
  const store = storeAt(":memory:");
  t.after(() => store.close());
  const incompatible = key(87).toBase58();
  const nextMint = key(88).toBase58();
  const global = Buffer.alloc(145);
  global.set(Buffer.from([167,232,232,177,200,108,114,127]));
  global.set(signer.toBuffer(), 113);
  let missing = true, wave = 0;
  const rows = [second, TROLL_MIGRATION].map(signature => ({ signature, slot: 20, blockTime: now - 5000 }));
  const later = { ...rows[0], signature: third };
  const rpc = async (method, [address]) => {
    if (method === "getSlot") return 100;
    if (method === "getBlockTime") return now;
    if (method === "getAccountInfo") return { value: { owner: String(PUMP), executable: false, data: [global.toString("base64"), "base64"] } };
    if (method === "getSignaturesForAddress") return wave ? [later, ...rows] : rows;
    if (method === "getTransaction") {
      if (address === second) return migration(second, incompatible);
      if (address === third) return migration(third, nextMint);
      return migration();
    }
    assert.equal(method, "getMultipleAccounts");
    const mint = address[1];
    const values = fixtureAccounts(canonicalPool(new PublicKey(mint)));
    if (mint === incompatible) {
      values[1].owner = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
      values[3] = null;
    }
    if (mint === nextMint && missing) values[1] = null;
    return { context: { slot: 100 }, value: values };
  };
  const guard = { check: async () => ({ checkedAt: Date.now(), context: 95, revisions: [{ slot: 1 }, { slot: 80 }] }) };
  const source = sourceEngine(rpc, store, guard);
  const keyForCursor = `migrations:${signer}`;
  assert.deepEqual(await source.discover(), { caughtUp: true, cursor: second,
    quarantined: [{ mint: incompatible, reason: "unsupported-token-2022-mint" }] });
  assert.ok(store.market(TROLL));
  assert.equal(store.market(incompatible), null);
  assert.equal(store.quarantineReason(incompatible, "1:80"), "unsupported-token-2022-mint");
  wave++;
  await assert.rejects(source.discover(), /wrong-account/);
  assert.equal(store.get(keyForCursor).head, second);
  assert.equal(store.quarantineReason(nextMint, "1:80"), null);
  missing = false;
  assert.equal((await source.discover()).cursor, third);
  assert.ok(store.market(nextMint));
});
