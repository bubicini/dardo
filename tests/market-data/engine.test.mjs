import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, PUMP, TOKEN, TOKEN_2022, WSOL, associatedToken, canonicalPool, decodeSnapshot, decodeObservationSnapshot, decodeExecutionSnapshot } from "../../services/live/pumpswap.mjs";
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
const userBase = key(64), userQuote = key(65), feeWallet = key(66), buybackWallet = key(67), creator = key(68);
const feeVault = associatedToken(feeWallet, WSOL), buybackVault = associatedToken(buybackWallet, WSOL);
const creatorAuthority = PublicKey.findProgramAddressSync([Buffer.from("creator_vault"), creator.toBuffer()], AMM)[0];
const creatorVault = associatedToken(creatorAuthority, WSOL);
const exactEvidence = { base: 24386686712n, gross: 7699619037n, lp: 15399239n,
  protocol: 3849810n, creator: 3849810n };
const retainedEvidence = { base: 3270700000n, gross: 1033626064n, lp: 2067253n,
  protocol: 516814n, creator: 516814n, buyback: 258407n };

function receipt({ swaps = ["buy", "sell"], nested = false, multi = false, mutate, extra = 0,
  variant = "buy", sellVariant = "sell", canonical = expected, amounts, argumentLength, virtualQuote = 0n } = {}) {
  const accountKeys = [];
  const index = address => {
    const name = String(address);
    if (!accountKeys.includes(name)) accountKeys.push(name);
    return accountKeys.indexOf(name);
  };
  const ix = (program, addresses, bytes, stackHeight) => ({ programIdIndex: index(program), accounts: addresses.map(index),
    data: utils.bytes.bs58.encode(bytes), stackHeight });
  function values(side) {
    const name = side === "buy" ? variant : sellVariant;
    const retained = name.endsWith("_v2"), exact = name.includes("exact");
    const { base, gross, lp, protocol, creator: creatorFee, buyback = 0n } = amounts ??
      (side === "buy" ? { base: 2_000_000n, gross: 2000n, lp: 4n, protocol: 1n, creator: 1n } :
        { base: 2_000_000n, gross: 1800n, lp: 4n, protocol: 1n, creator: 1n });
    const vault = side === "buy" ? gross + lp : gross - lp;
    const user = side === "buy" ? vault + protocol + creatorFee : vault - protocol - creatorFee;
    return { name, retained, exact, base, gross, lp, protocol, creatorFee, buyback, vault, user };
  }
  const swap = (side, depth) => {
    const { name, retained, exact, base, user } = values(side);
    const accounts = Array(retained ? 17 : side === "buy" ? 23 : 21).fill(signer);
    Object.assign(accounts, { 0: canonical.pool, 3: canonical.base, 4: WSOL, 5: userBase, 6: userQuote,
      7: canonical.baseVault, 8: canonical.quoteVault });
    if (retained) Object.assign(accounts, { 9: canonical.baseProgram, 10: TOKEN, 14: buybackVault });
    else {
      Object.assign(accounts, { 9: feeWallet, 10: feeVault, 11: canonical.baseProgram, 12: TOKEN, 17: creatorVault, 18: creatorAuthority });
      accounts.push(buybackWallet, buybackVault);
    }
    const data = Buffer.alloc(argumentLength ?? (side === "buy" && !retained ? 25 : 24));
    data.set(tag(`global:${name}`));
    data.writeBigUInt64LE(exact ? user : base, 8);
    data.writeBigUInt64LE(exact ? 1n : user, 16);
    return ix(AMM, accounts, data, depth);
  };
  const event = (side, depth) => {
    const { name, exact, retained, base, gross, lp, protocol, creatorFee, buyback, vault, user } = values(side);
    const instruction = Buffer.from(multi ? "multi_hop_swap" : name);
    const tail = side === "buy" ? 397 + instruction.length : 352;
    const data = Buffer.alloc(tail + (mutate === "layout" ? 1 : extra));
    data.writeBigUInt64LE(base, 8);
    data.writeBigUInt64LE((exact ? user : gross) + BigInt(mutate === "gross"), 56);
    data.writeBigUInt64LE(mutate === "fee-bps" ? 1n : exact && !amounts ? 19n : 20n, 64);
    data.writeBigUInt64LE(lp, 72);
    const feeRate = amounts ? 5n : 1n;
    data.writeBigUInt64LE(feeRate, 80);
    data.writeBigUInt64LE(protocol, 88);
    data.writeBigUInt64LE(vault, 96);
    data.writeBigUInt64LE(exact ? gross : user, 104);
    data.set(canonical.pool.toBuffer(), 112);
    data.set(signer.toBuffer(), 144);
    data.set(userBase.toBuffer(), 176);
    data.set(userQuote.toBuffer(), 208);
    if (!retained) { data.set(feeWallet.toBuffer(), 240); data.set(feeVault.toBuffer(), 272); }
    if (creatorFee) data.set(creator.toBuffer(), 304);
    data.writeBigUInt64LE(feeRate, 336);
    data.writeBigUInt64LE(creatorFee, 344);
    if (side === "buy") { data.writeUInt32LE(instruction.length, 393); data.set(instruction, 397); }
    if (data.length >= tail + 32) data.writeBigUInt64LE(buyback, tail + 24);
    if(data.length>=tail+89){data.writeBigUInt64LE(virtualQuote&((1n<<64n)-1n),tail+32);data.writeBigInt64LE(virtualQuote>>64n,tail+40);if(mutate==="holder")data.writeBigUInt64LE(1n,tail+65);}
    return ix(AMM, [mutate === "authority" ? signer : authority], Buffer.concat([Buffer.from("e445a52e51cb9a1d", "hex"),
      tag(side === "buy" ? "event:BuyEvent" : "event:SellEvent"), data]), depth);
  };
  const calls = (side, depth) => {
    if (!extra || mutate === "missing-cpi") return [];
    const { retained, base, gross, lp, protocol, creatorFee, buyback, user } = values(side);
    const move = (from, to, signer, mint, amount) => {
      const checked = mint.equals(canonical.base);
      const bytes = Buffer.alloc(checked ? 10 : 9);
      bytes[0] = checked ? 12 : 3;
      bytes.writeBigUInt64LE(amount, 1);
      if (checked) bytes[9] = mutate === "decimals" ? 7 : 6;
      return ix(checked ? canonical.baseProgram : TOKEN, checked ? [from, mint, to, signer] : [from, to, signer], bytes,
        mutate === "ambiguous" ? null : depth);
    };
    const fee = (to, amount) => side === "buy" ? move(userQuote, to, signer, WSOL, amount) :
      move(canonical.quoteVault, to, canonical.pool, WSOL, amount);
    const transfers = side === "buy" ? [move(canonical.baseVault, userBase, canonical.pool, canonical.base, base),
      move(userQuote, canonical.quoteVault, signer, WSOL, gross + lp + (retained ? protocol + creatorFee - buyback : 0n) -
        BigInt(mutate === "quote-cpi"))] :
      [move(userBase, canonical.baseVault, signer, canonical.base, base),
        move(canonical.quoteVault, userQuote, canonical.pool, WSOL, user)];
    if (!retained && protocol > buyback) transfers.push(fee(feeVault, protocol - buyback));
    if (!retained && creatorFee) transfers.push(fee(creatorVault, creatorFee));
    if (buyback) transfers.push(fee(mutate === "buyback-destination" ? feeVault : buybackVault, buyback));
    if (mutate === "nested-cpi") transfers.push(ix(key(91), [], Buffer.of(0), depth),
      { ...move(canonical.quoteVault, feeVault, canonical.pool, WSOL, 6n), stackHeight: depth + 1 });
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

test("receipt amounts from the handoff, each direct discriminator and Token-2022 CPI", () => {
  const canonical = canonicalPool(key(81), TOKEN_2022);
  const independent = { ...market, mint: String(canonical.base), pool: String(canonical.pool), tokenProgram: String(TOKEN_2022) };
  for (const name of ["buy_exact_quote_in", "buy_exact_quote_in_v2"]) {
    const tx = receipt({ swaps: ["buy"], variant: name, extra: 89, amounts: exactEvidence, canonical, nested: true });
    const [event] = decodeSwaps(tx, second, independent, 0, observedAmm);
    assert.deepEqual([event.instruction, event.base, event.quote, event.userQuote],
      [name, "24386686712", "7699619037", "7722717896"]);
  }
  const tx = receipt({ swaps: ["sell"], sellVariant: "sell_v2", extra: 89, amounts: retainedEvidence, canonical });
  const [event] = decodeSwaps(tx, second, independent, 0, observedAmm);
  assert.deepEqual([event.instruction, event.base, event.quote, event.userQuote, event.buyback],
    ["sell_v2", "3270700000", "1033626064", "1030525183", "258407"]);
  const bad = receipt({ swaps: ["sell"], sellVariant: "sell_v2", extra: 89, amounts: retainedEvidence, canonical, mutate: "buyback-destination" });
  assert.throws(() => decodeSwaps(bad, second, independent, 0, observedAmm), /swap-cpi-amount-mismatch/);
  const noCreator = receipt({ swaps: ["buy"], extra: 89, amounts: {
    base: 2_000_000n, gross: 2000n, lp: 4n, protocol: 1n, creator: 0n,
  } });
  assert.equal(decodeSwaps(noCreator, second, market, 0, observedAmm)[0].userQuote, "2005");
  for (const variant of ["buy", "buy_v2"]) {
    const [event] = decodeSwaps(receipt({ swaps: ["buy"], variant, extra: 89 }), second, market, 0, observedAmm);
    assert.equal(event.instruction, variant);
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

function fixtureAccounts(expectedPool = expected, extension = 18) {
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
  const base = mint(6), baseVault = vault(expectedPool.base, 900_000_000n, false);
  const values = [raw(AMM, pool), raw(TOKEN, base), raw(TOKEN, mint(9)), raw(TOKEN, baseVault),
    raw(TOKEN, vault(WSOL, 9_000_000_000n, true), 9_001_000_000), raw(AMM, config), null, null];
  if (expectedPool.baseProgram.equals(TOKEN_2022)) {
    const extended = Buffer.alloc(166 + 4 + 64);
    extended.set(base); extended[165] = 1; extended.writeUInt16LE(extension, 166); extended.writeUInt16LE(64, 168);
    extended.set(expectedPool.base.toBuffer(), 202);
    values[1] = raw(TOKEN_2022, extended);
    values[7] = raw(TOKEN_2022, Buffer.concat([baseVault, Buffer.of(2, 7, 0, 0, 0)]));
    values[3] = null;
  }
  return values;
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
    const values = fixtureAccounts(canonicalPool(new PublicKey(mint), mint === TROLL ? TOKEN : TOKEN_2022),
      mint === incompatible ? 14 : 18);
    if (mint === nextMint && missing) values[1] = null;
    return { context: { slot: 100 }, value: values };
  };
  const guard = { check: async () => ({ checkedAt: Date.now(), context: 95, revisions: [{ slot: 1 }, { slot: 80 }] }) };
  const source = sourceEngine(rpc, store, guard);
  const keyForCursor = `migrations:${signer}`;
  const first = await source.discover();
  assert.equal(first.cursor, second);
  assert.deepEqual(first.quarantined, [{ mint: incompatible, reason: "unsupported-token-2022-mint-extension-14" }]);
  assert.ok(store.market(TROLL));
  assert.equal(store.market(incompatible), null);
  assert.equal(store.quarantineReason(incompatible, "1:80"), "unsupported-token-2022-mint-extension-14");
  wave++;
  await assert.rejects(source.discover(), /wrong-account/);
  assert.equal(store.get(keyForCursor).head, second);
  assert.equal(store.quarantineReason(nextMint, "1:80"), null);
  missing = false;
  assert.equal((await source.discover()).cursor, third);
  assert.equal(store.market(nextMint).tokenProgram, String(TOKEN_2022));
});

test("old-mint authority lookup and historical migration catalog survive a restart", async t => {
  const path = join(directory(t), "catalog.sqlite");
  let store = storeAt(path);
  t.after(() => store.close());
  const old = key(89).toBase58(), newMint = key(90).toBase58();
  const oldMarket = canonicalPool(new PublicKey(old));
  const authorityReads = [], calls = [];
  const global = Buffer.alloc(145);
  global.set(Buffer.from([167,232,232,177,200,108,114,127])); global.set(signer.toBuffer(), 113);
  const oldRow = { signature: second, slot: 20, blockTime: now - 5000 };
  const newRow = { ...oldRow, signature: third };
  const read = async (method, [address, options]) => {
    if (method === "getSlot") return 100;
    if (method === "getBlockTime") return now;
    if (method === "getAccountInfo") return { value: { owner: String(PUMP), executable: false, data: [global.toString("base64"), "base64"] } };
    if (method === "getSignaturesForAddress") {
      if (address === String(oldMarket.creator)) {
        authorityReads.push(address);
        return [oldRow];
      }
      // A trading-pool scan would have to walk its busy post-graduation history.
      assert.notEqual(address, String(oldMarket.pool));
      assert.equal(address, String(signer));
      return options.before ? [oldRow] : [newRow];
    }
    if (method === "getTransaction") {
      calls.push(address);
      return address === second ? migration(second, old) : migration(third, newMint);
    }
    assert.equal(method, "getMultipleAccounts");
    return { context: { slot: 100 }, value: fixtureAccounts(canonicalPool(new PublicKey(address[1]))) };
  };
  const guard = { check: async () => ({ checkedAt: Date.now(), context: 95, revisions: [{ slot: 1 }, { slot: 80 }] }) };
  let source = sourceEngine(read, store, guard);
  const resolved = await Promise.all([source.resolve(old), source.resolve(old)]);
  assert.ok(resolved.every(row => row.pool === String(oldMarket.pool)));
  assert.equal(authorityReads.length, 1);
  assert.equal((await source.discover()).cursor, third);
  store.close();
  store = storeAt(path);
  source = sourceEngine(read, store, guard);
  const older = await source.discover({ historical: true });
  assert.deepEqual([older.cursor, older.done, older.proofs[0].mint], [second, true, old]);
  assert.equal((await source.resolve(old)).pool, String(oldMarket.pool));
  assert.equal(store.proof(newMint).signature, third);
  assert.ok(store.search(newMint).some(row => row.mint === newMint));
  assert.equal(authorityReads.length, 1);
  assert.equal(calls.filter(signature => signature === second).length, 2);
});

test("observed 24-byte exact-input legacy wire preserves strict CPI and argument validation", () => {
  const evidence = { ...exactEvidence, buyback: 1924905n };
  const opts = { swaps: ["buy"], variant: "buy_exact_quote_in", extra: 89, amounts: evidence, nested: true };
  const [event] = decodeSwaps(receipt({ ...opts, argumentLength: 24 }), second, market, 0, observedAmm);
  assert.deepEqual([event.base, event.quote, event.userQuote, event.vaultQuote, event.buyback],
    ["24386686712", "7699619037", "7722717896", "7715018276", "1924905"]);
  assert.throws(() => decodeSwaps(receipt({ ...opts, argumentLength: 26 }), second, market, 0, observedAmm), /unsupported-swap-arguments/);
  assert.throws(() => decodeSwaps(receipt({ ...opts, argumentLength: 24, mutate: "quote-cpi" }), second, market, 0, observedAmm), /swap-cpi-amount-mismatch/);
  assert.throws(() => decodeSwaps(receipt({ swaps: ["buy"], extra: 89, argumentLength: 24 }), second, market, 0, observedAmm), /unsupported-swap-arguments/);
});

test("positive virtual reserves are observation-only and physical depth excludes accrued fees", () => {
  const raw = fixtureAccounts();
  const bytes = Buffer.alloc(301);
  Buffer.from(raw[0].data[0], "base64").copy(bytes);
  bytes.writeBigUInt64LE(17_354_677_094n, 245);
  bytes.writeBigUInt64LE(5_893_081n, 271);
  bytes.writeBigUInt64LE(223_935_159n, 279);
  const values = () => raw.slice(0, 6).map(item => ({ ...item,
    owner: new PublicKey(item.owner), data: Buffer.from(item.data[0], "base64") }));
  const setPool = () => { raw[0].data[0] = bytes.toString("base64"); };
  setPool();
  assert.throws(() => decodeSnapshot(expected, values()), /unsupported-pool-mode/);
  assert.throws(() => decodeExecutionSnapshot(expected, values()), /unsupported-pool-mode/);
  const observed = decodeObservationSnapshot(expected, values());
  assert.equal(observed.poolMode, "boosted-observation");
  assert.equal(observed.mark, (9_000_000_000n + 17_354_677_094n) * 10n ** 15n / 900_000_000n);
  assert.equal(observed.depth, (9_000_000_000n - 5_893_081n - 223_935_159n) * 49n / 10000n);
  for (const flag of [243,244,269,270]) {
    bytes[flag] = 1; setPool();
    assert.throws(() => decodeObservationSnapshot(expected, values()), /unsupported-pool-mode/);
    bytes[flag] = 0;
  }
  // Even with zero virtual reserves, boosted-observation classification
  // must not fall through to the older relay decoder.
  bytes.writeBigUInt64LE(0n, 245); setPool();
  assert.ok(decodeSnapshot(expected, values()).depth > 0n);
  assert.throws(() => decodeExecutionSnapshot(expected, values()), /unsupported-pool-mode/);
  bytes.writeBigUInt64LE(0n, 271);
  bytes.writeBigUInt64LE(0n, 279); setPool();
  assert.equal(decodeExecutionSnapshot(expected, values()).depth, decodeSnapshot(expected, values()).depth);
  bytes.writeBigUInt64LE(9_000_000_000n, 279); setPool();
  assert.throws(() => decodeObservationSnapshot(expected, values()), /unbacked-quote-reserve/);
});

test("optional oldest-first archival lookup still requires a native migration proof", async t => {
  const store = storeAt(":memory:"); t.after(() => store.close());
  const old = key(89).toBase58(), canonical = canonicalPool(new PublicKey(old));
  const row = { signature: second, slot: 20, blockTime: now - 5000 };
  let archives = 0;
  const read = async (method, [address, options]) => {
    if (method === "getTransactionsForAddress") {
      archives++; assert.equal(address, String(canonical.pool));
      assert.equal(options.sortOrder, "asc"); assert.equal(options.limit, 12);
      return { data: [row], paginationToken: null };
    }
    if (method === "getTransaction") { assert.equal(address, second); return migration(second, old); }
    assert.equal(method, "getMultipleAccounts");
    return { context: { slot: 100 }, value: fixtureAccounts(canonical) };
  };
  const guard = { check: async () => ({ checkedAt: Date.now(), context: 95, revisions: [{ slot: 1 }, { slot: 80 }] }) };
  const source = sourceEngine(read, store, guard, () => {}, { oldestLookup: true });
  assert.equal((await source.resolve(old, { referenceSeed: false })).pool, String(canonical.pool));
  assert.equal((await source.resolve(old)).signature, second);
  assert.equal(archives, 1);
});

test("pinned boost buy-and-burn authenticates paired events and exact transfer/burn, counts once", async t => {
  const mint = new PublicKey("ki5BRf3ELmBXmZQShhBESjutNkaKMk3qCJqxnthpump");
  const canonical = canonicalPool(mint, TOKEN_2022);
  const m = { ...market, mint: String(mint), pool: String(canonical.pool), tokenProgram: String(TOKEN_2022) };
  const boostAuthority = PublicKey.findProgramAddressSync([Buffer.from("boost_vault"), canonical.pool.toBuffer()], AMM)[0];
  const boostVault = associatedToken(boostAuthority, WSOL);
  const payload = Buffer.from("3caa126b000000000b326a4569a095b8017aaf41a3bfe994765cfd7ebeffd44767eac31d1ad98cef306fe1f1780b5b951e8dffd1d1efbf3539f9646461543a7713bd9b3dd8a4d98215856372cbf1b89dabe6263279df56da5ed86da11e38ae18bd3c49b71443560ff4846287c1d2fcabd6f1815f697f540056fd165568611b00d3cae97482c12c6518f8a82d0000000018f8a82d000000004905a2c000000000b1411e180400000000000000000000000b8d6acbd7010000e79299f3d60700000000000000000000","hex");
  const operator = new PublicKey(payload.subarray(104,136));
  const quote = 766048280n, base = 3231843657n;
  const build = (mutate = "") => {
    const keys = [];
    const index = x => { x = String(x); if (!keys.includes(x)) keys.push(x); return keys.indexOf(x); };
    const ix = (program, accounts, bytes, depth) => ({ programIdIndex: index(program), accounts: accounts.map(index),
      data: utils.bytes.bs58.encode(bytes), stackHeight: depth });
    const args = Buffer.from("694406af000723a218f8a82d00000000d25100b700000000", "hex");
    const parent = ix(AMM, [canonical.pool, operator, canonical.global, mint, WSOL, canonical.baseVault, canonical.quoteVault,
      boostAuthority, boostVault, TOKEN_2022, TOKEN, authority, AMM], args, 1);
    const transfer = Buffer.alloc(10); transfer[0] = 12; transfer[9] = 9;
    transfer.writeBigUInt64LE(quote + BigInt(mutate === "transfer"), 1);
    const burn = Buffer.alloc(9); burn[0] = 8; burn.writeBigUInt64LE(base + BigInt(mutate === "burn"), 1);
    const buy = Buffer.alloc(504); buy.writeBigInt64LE(payload.readBigInt64LE(0), 0);
    buy.writeBigUInt64LE(base,8);
    for (const off of [56,96,104]) buy.writeBigUInt64LE(quote + BigInt(mutate === "buy"), off);
    buy.set(canonical.pool.toBuffer(),112);
    buy.writeUInt32LE(18,393);
    buy.write(mutate === "wrong-buy-name" ? "boost_buy_and_burn" : "buy_exact_quote_in",397);
    const makeEvent = (name, bytes) => ix(AMM, [authority], Buffer.concat([Buffer.from("e445a52e51cb9a1d","hex"), tag("event:"+name), bytes]), 2);
    const boost = Buffer.from(payload);
    if (mutate === "event") boost[144] ^= 1;
    const calls = [
      ix(TOKEN, [boostVault, WSOL, canonical.quoteVault, boostAuthority], transfer, 2),
      ix(TOKEN_2022, [canonical.baseVault, mint, mutate === "signer" ? signer : canonical.pool], burn, 2),
      makeEvent("BuyEvent", buy),
      ...(mutate === "missing-event" ? [] : [makeEvent("BoostBuyAndBurnEvent", boost)]),
    ];
    if (mutate === "duplicate") calls.push(makeEvent("BoostBuyAndBurnEvent", boost));
    if (["close-vault","close-wrong-account","close-wrong-authority","close-to-pool","close-nonempty","close-twice","close-before","extra-transfer"].includes(mutate)) {
      if (mutate === "close-nonempty") {
        const updated = Buffer.from(boost); updated.writeBigUInt64LE(1n,192);
        calls[3] = makeEvent("BoostBuyAndBurnEvent",updated);
      }
      const close = ix(TOKEN, [mutate === "close-wrong-account" ? canonical.quoteVault : boostVault,
        mutate === "close-to-pool" ? canonical.quoteVault : operator,
        mutate === "close-wrong-authority" ? signer : boostAuthority], Buffer.of(9), 2);
      if (mutate === "close-before") calls.unshift(close);
      else if (mutate === "extra-transfer") calls.push(ix(TOKEN,[boostVault,WSOL,canonical.quoteVault,boostAuthority],transfer,2));
      else { calls.push(close); if (mutate === "close-twice") calls.push(close); }
    }
    return { slot:477364763, blockTime:1796385340, meta:{err:null, innerInstructions:[{index:0,instructions:calls}]},
      transaction:{signatures:[second],message:{accountKeys:keys,instructions:[parent]}} };
  };
  const [trade] = decodeSwaps(build(), second, m, 0, observedAmm);
  assert.equal(decodeSwaps(build(), second, m, 0, observedAmm).length, 1);
  assert.equal(trade.fundingSource, "boost-vault");
  assert.equal(trade.userQuote, undefined);
  assert.deepEqual([trade.base,trade.quote,trade.kind,trade.amountProof], [String(base),String(quote),"boost-buy-burn","spl-cpi-burn"]);
  for (const mutate of ["transfer","burn","buy","event","signer","missing-event","duplicate","wrong-buy-name",
    "close-wrong-account","close-wrong-authority","close-to-pool","close-nonempty","close-twice","close-before","extra-transfer"])
    assert.throws(() => decodeSwaps(build(mutate),second,m,0,observedAmm), /boost/);
  const closed = decodeSwaps(build("close-vault"),second,m,0,observedAmm);
  assert.equal(closed.length,1);
  assert.equal(closed[0].boostVaultClosed,true);
  assert.deepEqual([closed[0].base,closed[0].quote,closed[0].price],[trade.base,trade.quote,trade.price]);
  assert.throws(() => decodeSwaps(build(),second,m,0,null), /unsupported-boost-revision/);
  const path = join(directory(t),"boost.sqlite");
  let store = storeAt(path);
  store.register(m);
  const coverage = { since:1796385340, through:1796385340, gap:false, verifiedAt:Date.now() };
  store.apply(m.mint,[trade,trade],coverage,{head:second});
  store.close(); store = storeAt(path); t.after(()=>store.close());
  assert.equal(store.trades(m.mint,Number.MAX_SAFE_INTEGER).length,1);
  assert.equal(store.trades(m.mint,Number.MAX_SAFE_INTEGER)[0].kind,"boost-buy-burn");
  assert.equal(store.snapshot(m.mint,"5m").candles[0].quote,String(quote));
  assert.equal(store.snapshot(m.mint,"5m").candles[0].trades,1);
});

test("new observed revision candidate requires the exact standard 89-byte event and CPI proof",()=>{
 const pin={...observedAmm,slot:477469907,payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"};
 const tx={...receipt({swaps:["buy"],extra:89,nested:true,variant:"buy_exact_quote_in"}),slot:pin.slot+1};
 const events=decodeSwaps(tx,second,market,0,pin);
 assert.equal(events.length,1);assert.equal(events[0].candidateRevision,true);assert.equal(events[0].amountProof,"spl-cpi");
 for(const options of [{extra:88},{extra:89,multi:true},{extra:89,mutate:"decimals"}]) {
  assert.throws(()=>decodeSwaps({...receipt(options),slot:pin.slot+1},second,market,0,pin));
 }
});

test("positive virtual receipt observation is explicit, pinned and CPI reconciled",()=>{
 const pin={...observedAmm,slot:477469907,payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"};
 const tx=(options={})=>({...receipt({extra:89,nested:true,variant:"buy_exact_quote_in",virtualQuote:17315764254n,...options}),slot:pin.slot+1});
 assert.throws(()=>decodeSwaps(tx(),second,market,0,pin),/unsupported-swap-fee-mode/);
 const rows=decodeSwaps(tx(),second,market,0,pin,{virtualObservation:true});
 assert.equal(rows.length,2);assert.ok(rows.every(x=>x.observationOnly&&x.amountProof==="spl-cpi"&&x.virtualEvidence.virtualQuote==="17315764254"));
 for(const options of [{virtualQuote:-1n},{mutate:"holder"},{mutate:"quote-cpi"},{multi:true}]){
  assert.throws(()=>decodeSwaps(tx(options),second,market,0,pin,{virtualObservation:true}));
 }
 assert.throws(()=>decodeSwaps(tx(),second,market,0,{...pin,payloadSha:"0".repeat(64)},{virtualObservation:true}));
});

test("historical 2025 layouts reconcile original 304 and 352 byte PumpSwap events",()=>{
 for(const length of [304,352]){
  const tx=receipt({extra:16,swaps:["buy"],argumentLength:24,amounts:{base:2000000n,gross:2000n,lp:4n,protocol:1n,creator:length===304?0n:1n}});
  tx.slot=100;
  const parent=tx.transaction.message.instructions[0],keys=tx.transaction.message.accountKeys;
  parent.accounts[15]=keys.indexOf(String(authority));parent.accounts[16]=keys.indexOf(String(AMM));
  parent.accounts=parent.accounts.slice(0,length===304?17:19);
  const group=tx.meta.innerInstructions[0].instructions,event=group.at(-1);
  event.data=utils.bytes.bs58.encode(Buffer.from(utils.bytes.bs58.decode(event.data)).subarray(0,16+length));
  const rows=decodeSwaps(tx,second,market,0,null,{historicalObservation:true});
  assert.equal(rows.length,1);assert.equal(rows[0].quote,"2000");assert.equal(rows[0].amountProof,"spl-cpi");assert.equal(rows[0].observationOnly,true);
  group.splice(0,1);
  assert.throws(()=>decodeSwaps(tx,second,market,0,null,{historicalObservation:true}),/swap-cpi-amount-mismatch/);
 }
});

test("historical native multi-hop requires exact pool and user SPL transfers",()=>{
 const tx=receipt({extra:89,swaps:["buy"],variant:"buy_exact_quote_in_v2",argumentLength:24});
 const parent=tx.transaction.message.instructions[0],keys=tx.transaction.message.accountKeys;
 const index=a=>{const k=String(a);if(!keys.includes(k))keys.push(k);return keys.indexOf(k);};
 const fixed=Array(16).fill(signer);Object.assign(fixed,{0:signer,1:userQuote,2:userBase,3:expected.global,6:buybackVault,7:TOKEN,10:authority,11:AMM});
 parent.accounts=[...fixed,expected.base,WSOL,expected.pool,expected.baseVault,expected.quoteVault].map(index);
 const args=Buffer.from(utils.bytes.bs58.decode(parent.data));tag("global:multi_hop_swap").copy(args);parent.data=utils.bytes.bs58.encode(args);
 const group=tx.meta.innerInstructions[0].instructions,event=group.at(-1),raw=Buffer.from(utils.bytes.bs58.decode(event.data)),oldLen=raw.readUInt32LE(16+393),name=Buffer.from("multi_hop_swap"),prefix=Buffer.from(raw.subarray(0,16+397));
 prefix.writeUInt32LE(name.length,16+393);event.data=utils.bytes.bs58.encode(Buffer.concat([prefix,name,raw.subarray(16+397+oldLen)]));
 const rows=decodeSwaps(tx,second,market,0,null,{historicalObservation:true});
 assert.equal(rows.length,1);assert.equal(rows[0].quote,"2000");assert.equal(rows[0].instruction,"multi_hop_swap");assert.equal(rows[0].observationOnly,true);
 group.splice(0,1);assert.throws(()=>decodeSwaps(tx,second,market,0,null,{historicalObservation:true}),/swap-cpi-amount-mismatch/);
});


test("historical observed double-flag buy requires exact arguments and full CPI proof",()=>{
 const pin={...observedAmm,slot:477469907,payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"};
 for(const amounts of [
   {base:734923012n,gross:249999588n,lp:500000n,protocol:125000n,creator:125000n,buyback:62500n},
   {base:1476101803n,gross:500000001n,lp:1000001n,protocol:250001n,creator:250001n,buyback:125000n},
 ]){
  const build=(flags=[1,1],mutate)=>{
   const tx=receipt({swaps:["buy"],extra:89,amounts,argumentLength:26,mutate});
   tx.slot=pin.slot+1;
   const parent=tx.transaction.message.instructions[0],keys=tx.transaction.message.accountKeys;
   parent.accounts[15]=keys.indexOf(String(authority));parent.accounts[16]=keys.indexOf(String(AMM));
   const args=Buffer.from(utils.bytes.bs58.decode(parent.data));args[24]=flags[0];args[25]=flags[1];parent.data=utils.bytes.bs58.encode(args);
   const event=tx.meta.innerInstructions[0].instructions.at(-1),raw=Buffer.from(utils.bytes.bs58.decode(event.data));
   raw[16+352]=1;event.data=utils.bytes.bs58.encode(raw);
   return tx;
  };
  const opts={historicalObservation:true};
  const rows=decodeSwaps(build(),second,market,0,pin,opts);
  assert.equal(rows.length,1);assert.equal(rows[0].quote,String(amounts.gross));assert.equal(rows[0].base,String(amounts.base));assert.equal(rows[0].observationOnly,true);
  assert.throws(()=>decodeSwaps(build(),second,market,0,pin),/unsupported-swap-arguments/);
  for(const flags of [[0,1],[1,0],[1,2]])assert.throws(()=>decodeSwaps(build(flags),second,market,0,pin,opts),/unsupported-swap-arguments/);
  assert.throws(()=>decodeSwaps(build([1,1],"quote-cpi"),second,market,0,pin,opts),/swap-cpi-amount-mismatch/);
 }
});


test("historical two-hop buy reconciles pool-paid buyback from finalized receipt 477611622",()=>{
 const pin={...observedAmm,slot:477469907,payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"};
 const sig="2PBa54BS5LMr6WpgWd7uRKU14onRfXAN7zrE5ESoofTERJjSR4BF4YiVUu9m1uNxrmWUrtuyi4MXoc5ga1V3QzFU";
 const accounts=["FY5bLN5cozN2cfD3urrSFgP6U85xsCBnbNSEj8kywFaB","AU6JuvanZJ4EskYh9tvspoBQpMKTo1Q7iyGgNmYX4ZQ1","FWAS36sEtbY3F5Yee65MsxxgS1dGp8rTQ3Ng7CUnnMUE","ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw","5PHirr8joyTMp9JMm6nW7hNDVyEYdkzDqazxPD7RaTjx","CYdX8vH1A7o88FakvKym5oWkgGAeECEN8e2zVaPdoqMB","HjQjngTDqoHE6aaGhUqfz9aQ7WZcBRjy5xB8PScLSr8i",String(TOKEN),String(TOKEN_2022),"11111111111111111111111111111111",String(authority),String(AMM),"6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P","4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf","8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt","Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1",TROLL,String(WSOL),String(expected.pool),String(expected.baseVault),String(expected.quoteVault),"H1L5hW33MEbfNu13991ZREJSZrPzor2KXPFQwtMZpump",TROLL,"9FN3RTt7zfhd4yKhet4iixq24P3XFNx948fGkNfzjMnY","4ni5dpPqAM2wn6aQBHrUZD24AV87fu8UKTEdBYC1oqdk","D5icqDQgCbrsSHt3oxrLiHXBTMEVSR5qaBtGrccn4gv9"];
 // Original finalized receipt event, SHA-256 checked before mutation.
 const eventHex=[
  "e445a52e51cb9a1d67f4521f2cf577773879136b00000000cfbe550100000000",
  "85ff700000000000000000000000000085ff700000000000fd638b951f250000",
  "9ab3c3c9440c000085ff70000000000000000000000000000000000000000000",
  "0500000000000000750e00000000000010f170000000000010f1700000000000",
  "3a6a41b14153f8720e8b8ef112fe2be81c3fbfe8e04e30a1cdf02289d5ed0efd",
  "d7f9d06f5e4bd3e645df923b5a949d0a8de633828d25b18337f067dfabed110c",
  "0000000000000000000000000000000000000000000000000000000000000000",
  "8ca9dded4ad15042fdaf5e27629d7ecddb898edb40f54534c2fae27ae0f6a2ee",
  "0000000000000000000000000000000000000000000000000000000000000000",
  "0000000000000000000000000000000000000000000000000000000000000000",
  "0a5a1c6256b28bb1b8a5fd1ca64671fe62a63f2c7682b3d11ce7f1b58814e1c9",
  "0000000000000000000000000000000000000000000000000000000000000000",
  "000000000000000000000000000000000000000000000000000e0000006d756c",
  "74695f686f705f73776170000000000000000000000000000000008813000000",
  "0000003a07000000000000000000000000000000000000000000000051a870e1",
  "598c030000000000000000000000000000000000000000000000000000000000",
  "00000000",
 ].join("");
 const build=(mutate="")=>{
  const keys=[],index=x=>{x=String(x);if(!keys.includes(x))keys.push(x);return keys.indexOf(x);};
  const ix=(program,accounts,bytes,depth)=>({programIdIndex:index(program),accounts:accounts.map(index),data:utils.bytes.bs58.encode(Buffer.from(bytes,"hex")),stackHeight:depth});
  const parent=ix(AMM,accounts,"2b644913e9f66f9485ff7000000000000100000000000000",2);
  const raw=Buffer.from(eventHex,"hex");
  assert.equal(raw.length,516);
  assert.equal(createHash("sha256").update(raw).digest("hex"),"5f3a304df6c83d7cc83eb6156df20a50ce8ff3d20154f8d457c38363c04dee94");
  if(mutate==="fee")raw.writeBigUInt64LE(3702n,16+88);
  const calls=[parent,
   ix(TOKEN,[accounts[1],WSOL,accounts[20],accounts[0]],mutate==="input"?"0c84ff70000000000009":"0c85ff70000000000009",3),
   ix(TOKEN,[accounts[20],WSOL,mutate==="destination"?accounts[5]:accounts[6],mutate==="signer"?accounts[0]:accounts[18]],"0c3a0700000000000009",3),
   ix(AMM,[authority],raw,3),
   ix(TOKEN,[accounts[19],TROLL,mutate==="peer"?accounts[2]:accounts[25],accounts[18]],"0ccfbe55010000000006",3),
   ix(TOKEN_2022,[accounts[24],accounts[21],accounts[2],accounts[23]],"0c71dbb5d11b00000006",3)];
  if(mutate==="missing")calls.splice(2,1);
  return {slot:477611622,blockTime:1796438328,meta:{err:null,innerInstructions:[{index:0,instructions:calls}]},transaction:{signatures:[sig],message:{accountKeys:keys,instructions:[ix(key(99),[],Buffer.of(0),1)]}}};
 };
 const opts={historicalObservation:true};
 const [row]=decodeSwaps(build(),sig,market,0,pin,opts);
 assert.deepEqual([row.base,row.quote,row.userQuote,row.vaultQuote,row.buyback,row.amountProof,row.observationOnly],["22396623","7401744","7405445","7403595","1850","spl-cpi",true]);
 for(const mutate of ["fee","input","destination","signer","peer","missing"])assert.throws(()=>decodeSwaps(build(mutate),sig,market,0,pin,opts),/swap-cpi-amount-mismatch/);
 assert.throws(()=>decodeSwaps(build(),sig,market,0,pin),/unsupported-event-layout/);
});


test("historical real retained budget and nested Pump sell reconcile exact receipts",async()=>{
 const {readFileSync}=await import("node:fs");
 const rows=JSON.parse(readFileSync(new URL("./fixtures/h53h-real-amount-receipts.json",import.meta.url),"utf8"));
 const revision={...observedAmm,slot:477469907,payloadSha:"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"};
 function build(row,mutate=false){
  const keys=[],index=x=>{if(!keys.includes(x))keys.push(x);return keys.indexOf(x)};
  const ix=x=>{
   const d=Buffer.from(x.dataHex,"hex");
   if(mutate&&x.program===String(TOKEN)&&x.depth=== (row.slot===477513439?3:4)&&x.accounts.includes(TROLL)&&x.accounts.includes(String(expected.baseVault)))d.writeBigUInt64LE(d.readBigUInt64LE(1)+1n,1);
   return {programIdIndex:index(x.program),accounts:x.accounts.map(index),data:utils.bytes.bs58.encode(d),stackHeight:x.depth};
  };
  const outer=ix(row.instructions[0]),children=row.instructions.slice(1).map(ix);
  const tx={slot:row.slot,blockTime:row.time,transaction:{signatures:[row.signature],message:{accountKeys:keys,instructions:[outer]}},meta:{err:null,innerInstructions:[{index:0,instructions:children}]}};
  return tx;
 }
 const expectAmounts=[["646537274","197964000","198557892","198508401","49491"],["464367498","145178648","145106058","145142353","36295"]];
 for(let i=0;i<rows.length;i++){
  const row=rows[i],options={historicalObservation:true,virtualObservation:true};
  const events=decodeSwaps(build(row),row.signature,market,0,revision,options);
  assert.equal(events.length,1);
  assert.deepEqual([events[0].base,events[0].quote,events[0].userQuote,events[0].vaultQuote,events[0].buyback],expectAmounts[i]);
  assert.equal(events[0].observationOnly,true);assert.equal(events[0].amountProof,"spl-cpi");
  assert.throws(()=>decodeSwaps(build(row,true),row.signature,market,0,revision,options),/swap-cpi-amount-mismatch/);
 }
});
