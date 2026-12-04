// Focused real-series acceptance after 11/14 checks passed at 1c39c23.
// No skipped unsupported transactions, no production DB, no approved pins or writes.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, TOKEN, TOKEN_2022, canonicalPool } from "../live/pumpswap.mjs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { assert, decodeSwaps, migrationProof, TROLL, TROLL_MIGRATION } from "./wire.mjs";

// Names copied from the pinned official IDL, for diagnostics only.
const instructionNames = {
  "2d3da597680031bd": "admin_cto_pool",
  "d10b7357d5177ccc": "admin_update_token_incentives",
  "694406af000723a2": "boost_buy_and_burn",
  "66063d1201daebea": "buy",
  "c62e1552b4d9e870": "buy_exact_quote_in",
  "c2ab1c46684d5b2f": "buy_exact_quote_in_v2",
  "b817ee6167c5d33d": "buy_v2",
  "253a237ebe35e4c5": "claim_cashback",
  "1004471ccc01281b": "claim_token_incentives",
  "f945a4da9667548a": "close_user_volume_accumulator",
  "a039592ab58b2b42": "collect_coin_creator_fee",
  "c9cff3724b6f2fbd": "create_config",
  "e992d18ecf6840bc": "create_pool",
  "f223c68952e1f2b6": "deposit",
  "b9adbb5ad80feee9": "disable",
  "ea66c2cb96483ee5": "extend_account",
  "8ce9215e845ac28f": "init_boost",
  "5e06ca73ff60e8b7": "init_user_volume_accumulator",
  "d0089f044aaf103a": "migrate_pool_coin_creator",
  "2b644913e9f66f94": "multi_hop_swap",
  "33e685a4017f83ad": "sell",
  "5df6823ce7e940b2": "sell_v2",
  "e3954c2a8227eacd": "set_boost_authority",
  "d295802dbc3a4eaf": "set_coin_creator",
  "6faca2e87259d58e": "set_reserved_fee_recipients",
  "20f6bf3408c949ba": "sweep_creator_fee",
  "0830be07b644b7e5": "sweep_protocol_fee",
  "561fc057a3574fee": "sync_user_volume_accumulator",
  "75a1a04adf897663": "toggle_boost",
  "7367e0ffbd5956c3": "toggle_cashback_enabled",
  "01096fd0641fffa3": "toggle_mayhem_mode",
  "8b348655e4e56cf1": "transfer_creator_fees_to_pump",
  "01214eb921432c5c": "transfer_creator_fees_to_pump_v2",
  "a1b028d53cb8b3e4": "update_admin",
  "fbe0ab92a01a71e9": "update_buyback_config",
  "3dafa0f9424288af": "update_creator_fee_config",
  "68b867f258976b14": "update_fee_config",
  "b712469c946da122": "withdraw"
};
const eventNames = {
  "2f23a3f9969d937a": "AdminCtoPoolEvent",
  "93fa6c78f71d43de": "AdminUpdateTokenIncentivesEvent",
  "3f451c16305cc2b9": "BoostBuyAndBurnEvent",
  "67f4521f2cf57777": "BuyEvent",
  "e2d6f62107f293e5": "ClaimCashbackEvent",
  "4facf631cd5bcee8": "ClaimTokenIncentivesEvent",
  "929fbdac925838f4": "CloseUserVolumeAccumulatorEvent",
  "e8f5c2eeeada3a59": "CollectCoinCreatorFeeEvent",
  "6b34598137e25116": "CreateConfigEvent",
  "b1310cd2a076a774": "CreatePoolEvent",
  "78f83d531f8e6b90": "DepositEvent",
  "6bfdc14ce4ca1b68": "DisableEvent",
  "6161d7905d92167c": "ExtendAccountEvent",
  "ae7c4af90451f611": "InitBoostEvent",
  "86240d48e86582d8": "InitUserVolumeAccumulatorEvent",
  "aadd52c793a5f72e": "MigratePoolCoinCreatorEvent",
  "2bbcfa12dd4bbb5f": "ReservedFeeRecipientsEvent",
  "3e2f370aa503dc2a": "SellEvent",
  "f2e7eb664163bdd3": "SetBondingCurveCoinCreatorEvent",
  "5980f08d5bca4769": "SetBoostAuthorityEvent",
  "966bc77b7ccf66e4": "SetMetaplexCoinCreatorEvent",
  "82a42461e48287a5": "SweepPoolFeeEvent",
  "c57aa77c74515bff": "SyncUserVolumeAccumulatorEvent",
  "e198ab57f63f42ea": "UpdateAdminEvent",
  "98c67c7c6af67fbf": "UpdateCreatorFeeConfigEvent",
  "5a1741233ef4bcd0": "UpdateFeeConfigEvent",
  "1609851aa02c47c0": "WithdrawEvent"
};
const seeds = [
  { mint: TROLL, signature: TROLL_MIGRATION, slot: 334769623 },
  { mint: "DZ23m3Vv9e3N6hEitRyCiRGuyB1tC5J9zY3sLeRCpump", signature: "E75Lc1h7Gyq8iMKRXstZD6B4F1Baa3EQ2YMdsx5wTiU6eZmYN77zhs2ydPhEArbK8tEyUHsnLpJWscrjPYmmcML", slot: 477363332 },
  { mint: "ki5BRf3ELmBXmZQShhBESjutNkaKMk3qCJqxnthpump", signature: "483bhAWfH2T8pJZjb85Xcn7BunvK2exxQD7F5YpGB2BXJaTwxz3q69ffVCW8jH89eG6Bm7FKjNDKSqW7jHxSfi2q", slot: 477363292 },
  { mint: "CfAVpLDLKt7ciMkmrY64DWAHN9Smc2G2ig6sthpipump", signature: "5CREJMARbDQtcMxeHahuein7GELWEHi3NCFLiZRnrrLU2MQQByHZqVwcLn9tLAX5DHUVSEapiU7GUhq1RP6jWSHb", slot: 477361156 },
  { mint: "FZPDhRwokFo1EtdWR9AeSdadQaVKGtV2VGkmCi3pump", signature: "5xLRj7DUByyJtrW6dNGys9hWDcHTF8a2UWe65huXwxk2y32dp7TxQ3cr2isbHFhWVpLNLfsFMXzc6eKEAAyG1knQ", slot: 477360181 },
];
const blocker = { signature: "3gT6w4XjH297gSohtZ2XnUsUhbCVrwUS8rr79zUJMnzAfn8VwqNwa9TEjYtk5hoVNemEfjNhBr9PDW8bMfYyLxcE", slot: 477364763 };
const finalized = { commitment: "finalized" };
const emit = (kind, detail) => console.log(JSON.stringify({ kind, ...detail }));
const safe = error => ({
  reason: /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : "acceptance-failed",
  receipt: /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(error?.receiptSignature ?? "") ? error.receiptSignature : undefined,
  slot: Number.isSafeInteger(error?.receiptSlot) ? error.receiptSlot : undefined,
  rpcCode: Number.isSafeInteger(error?.rpcCode) ? error.rpcCode : undefined,
  instruction: error?.swapInstruction,
  amounts: error?.amountProof,
});
let governor, start, store, folder, reads = 0;
const maxReads = 160;
async function receipt(rpc, row) {
  const tx = await rpc("getTransaction", [row.signature, { ...finalized, encoding: "json", maxSupportedTransactionVersion: 1 }], 2);
  assert(tx?.transaction?.signatures?.[0] === row.signature && tx.slot === row.slot && tx.meta && !tx.meta.err, "receipt-identity-mismatch");
  return tx;
}
function instructions(tx) {
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? [])];
  return [
    ...tx.transaction.message.instructions.map((ix, outer) => ({ ix, outer, inner: -1 })),
    ...tx.meta.innerInstructions.flatMap(g => g.instructions.map((ix, inner) => ({ ix, outer: g.index, inner }))),
  ].map(({ ix, outer, inner }) => ({
    outer, inner, depth: ix.stackHeight, program: keys[ix.programIdIndex],
    accounts: ix.accounts.map(i => keys[i]), data: Buffer.from(utils.bytes.bs58.decode(ix.data)),
  }));
}
function inspect(tx, candidatePools) {
  return instructions(tx).flatMap(ix => {
    if (ix.program !== String(AMM)) return [];
    const tag = ix.data.subarray(0,8).toString("hex");
    const event = tag === "e445a52e51cb9a1d" ? ix.data.subarray(8,16).toString("hex") : null;
    return [{ outer: ix.outer, inner: ix.inner, depth: ix.depth, tag, name: instructionNames[tag] ?? null,
      eventTag: event, eventName: event ? eventNames[event] ?? null : null,
      bytes: ix.data.length, accountCount: ix.accounts.length, firstAccount: ix.accounts[0],
      pools: candidatePools.filter(pool => ix.accounts.includes(pool)),
      // Only short instruction arguments, never raw full transactions.
      ...(event === null && ix.data.length <= 64 ? { argsHex: ix.data.subarray(8).toString("hex") } : {}),
      ...(["BoostBuyAndBurnEvent", "InitBoostEvent"].includes(eventNames[event]) && ix.data.length <= 256 ?
        { eventPayloadHex: ix.data.subarray(16).toString("hex") } : {}),
      ...(eventNames[event] === "BuyEvent" && ix.data.length === 520 ? {
        buyFields: Object.fromEntries([["timestamp",0],["base",8],["quote",56],["lpFee",72],["protocolFee",88],
          ["vaultQuote",96],["userQuote",104],["creatorFee",344],["cashback",423],["buyback",439],["holder",480]]
          .map(([field,offset]) => [field,String(ix.data.readBigUInt64LE(16+offset))])),
        buyName: ix.data.subarray(16+397,16+415).toString("utf8"),
      } : {}) }];
  });
}
function capture(mint) {
  const snap = store.snapshot(mint, "5m");
  assert(snap?.readiness.dataAvailable && snap.spot && snap.candles.length &&
    snap.coverage && !snap.coverage.gap && BigInt(snap.market.reference.depth) > 0n, "market-data-incomplete");
  const trades = store.trades(mint, Number.MAX_SAFE_INTEGER);
  assert(trades.length && store.proof(mint) && store.get(`sync:${mint}`)?.head, "missing-persisted-market-series");
  return { mint, market: snap.market, spot: snap.spot, candles: snap.candles, coverage: snap.coverage,
    trades, proof: store.proof(mint), cursor: store.get(`sync:${mint}`) };
}
try {
  const key = process.env.HELIUS_API_KEY?.trim();
  assert(key && process.env.DARDO_HELIUS_BUDGET_DB, "developer-mainnet-unconfigured");
  const pins = JSON.parse(readFileSync(process.env.DARDO_SOURCE_SHADOW_PINS ?? ".dardo-data/pins.candidate.json", "utf8"));
  governor = configuredGovernor(); start = governor.status();
  assert(start.active && start.open, "credit_budget");
  const rpc = mainnetRead(key, { take(...args) {
    if (reads >= maxReads) return "credit_budget";
    const deny = governor.take(...args); if (!deny) reads++; return deny;
  } });
  await rpc("getGenesisHash", [], 1);
  const guard = compatibility(rpc, pins), checked = await guard.check();
  emit("PROGRAMS", checked);
  const pools = seeds.map(row => String(canonicalPool(new PublicKey(row.mint)).pool));
  const tx = await receipt(rpc, blocker);
  const wire = inspect(tx, pools);
  const original = seeds[2];
  const originalPool = pools[2];
  const expected = canonicalPool(new PublicKey(original.mint), TOKEN_2022);
  const vaults = [String(expected.baseVault), String(expected.quoteVault)];
  // Include ALL SPL calls under the parent, including vault cleanup, so a
  // rejected receipt yields the complete public evidence in the same run.
  const tokenCalls = instructions(tx).filter(ix => [String(TOKEN), String(TOKEN_2022)].includes(ix.program) &&
    ix.outer === 2).map(ix => ({
    outer: ix.outer, inner: ix.inner, depth: ix.depth, program: ix.program, accounts: ix.accounts,
    opcode: ix.data[0], dataHex: ix.data.length <= 32 ? ix.data.toString("hex") : null,
    touchesPoolReserve: ix.accounts.some(account => vaults.includes(account)),
  }));
  emit("BLOCKED_RECEIPT_WIRE", { ...blocker, originalMint: original.mint, originalPool, instructions: wire, tokenCalls });
  folder = mkdtempSync(join(tmpdir(), "dardo-series-"));
  const path = join(folder, "series.sqlite");
  store = storeAt(path);
  const engine = sourceEngine(rpc, store, guard);
  const results = [], failures = [];
  let originalResolved = false;
  const blockerCandidates = wire.flatMap(row => row.pools);
  if (process.env.DARDO_GATE6_RECEIPT_ONLY === "1") {
    // Earlier owner runs already proved the three live series and reopen equality.
    // Independently verify and persist the exact historical receipt; do not claim
    // continuous coverage from this isolated receipt or overwrite a live cursor.
    assert(blockerCandidates.includes(originalPool), "missing-original-pool");
    const migrated = await receipt(rpc, original);
    const proof = migrationProof(migrated, original.signature).find(p => p.mint === original.mint);
    assert(proof?.pool === originalPool, "missing-migration-proof");
    store.saveProof(proof);
    const item = await engine.resolve(original.mint, { referenceSeed: false });
    assert(item?.pool === originalPool, "no-compatible-market");
    const { events } = await engine.inspectSwapReceipt(blocker, item);
    assert(events.length === 1 && events[0].kind === "boost-buy-burn" &&
      events[0].instruction === "boost_buy_and_burn" && events[0].amountProof === "spl-cpi-burn" &&
      events[0].fundingSource === "boost-vault" && events[0].userQuote === undefined &&
      events[0].base === "3231843657" && events[0].quote === "766048280" &&
      events[0].outer === 2 && events[0].inner === 2 && events[0].side === "buy",
      "boost-evidence-mismatch");
    const event = events[0];
    emit("ORIGINAL_RECEIPT_DECODED", { mint: item.mint, pool: item.pool, count: events.length, evidence: events });
    // Negative proof against a real transaction, rather than just a fixture.
    const modified = structuredClone(tx);
    const ix = modified.meta.innerInstructions.find(group => group.index === 2).instructions[1];
    const bytes = Buffer.from(utils.bytes.bs58.decode(ix.data)); bytes[1] ^= 1;
    ix.data = utils.bytes.bs58.encode(bytes);
    let rejected = false;
    try { decodeSwaps(modified, blocker.signature, item, event.order, checked.revisions[1]); }
    catch (error) { rejected = error.message === "boost-cpi-amount-mismatch"; }
    assert(rejected, "mutated-boost-receipt-accepted");
    await engine.verify(true);
    const coverage = { since: event.time, through: event.time, gap: true, verifiedAt: null,
      historyFloorSlot: Math.max(item.slot, checked.revisions[1].slot) };
    store.apply(item.mint, [event, event], coverage, null);
    store.close(); store = storeAt(path);
    const snap = store.snapshot(item.mint, "5m"), rows = store.trades(item.mint, Number.MAX_SAFE_INTEGER);
    assert(rows.length === 1 && rows[0].signature === blocker.signature && rows[0].kind === "boost-buy-burn" &&
      rows[0].quote === event.quote && rows[0].base === event.base && rows[0].ordinal === event.order &&
      snap.candles.length === 1 && snap.candles[0].quote === event.quote && snap.candles[0].trades === 1 &&
      snap.candles[0].close === event.price && snap.coverage.gap && !snap.readiness.dataAvailable &&
      store.get(`sync:${item.mint}`) === null && store.proof(item.mint)?.signature === original.signature,
      "boost-persistence-mismatch");
    emit("RECEIPT_ACCEPTANCE", { accepted: true, originalResolved: true, mutationRejected: true,
      persistedOnce: true, historyClaimed: false, receipt: blocker.signature, slot: blocker.slot, quote: event.quote,
      base: event.base, kind: event.kind, candle: snap.candles[0] });
  } else {
  for (const seed of seeds) {
    try {
      const migrated = await receipt(rpc, seed);
      const proof = migrationProof(migrated, seed.signature).find(p => p.mint === seed.mint);
      assert(proof && proof.pool === String(canonicalPool(new PublicKey(seed.mint)).pool), "missing-migration-proof");
      store.saveProof(proof);
      const item = await engine.resolve(seed.mint, { referenceSeed: false });
      assert(item?.pool === proof.pool, "no-compatible-market");
      if (item.pool === originalPool && blockerCandidates.includes(item.pool)) {
        try {
          const decoded = decodeSwaps(tx, blocker.signature, item, 0, checked.revisions[1]);
          assert(decoded.length === 1 && decoded[0].kind === "boost-buy-burn" &&
            decoded[0].amountProof === "spl-cpi-burn" && decoded[0].base === "3231843657" &&
            decoded[0].quote === "766048280" && decoded[0].side === "buy", "boost-evidence-mismatch");
          emit("ORIGINAL_RECEIPT_DECODED", { mint: item.mint, pool: item.pool, count: decoded.length, evidence: decoded });
          originalResolved = true;
        } catch (error) {
          emit("ORIGINAL_RECEIPT_REJECTED", { mint: item.mint, pool: item.pool, ...safe(error) });
        }
      }
      const sync = await engine.sync(seed.mint);
      assert(sync.caughtUp, "market-data-incomplete");
      const result = capture(seed.mint);
      results.push(result);
      emit("SERIES", { mint: seed.mint, pool: item.pool, symbol: item.symbol, name: item.name, tokenProgram: item.tokenProgram,
        poolMode: result.market.poolMode, reference: result.market.reference, spot: result.spot, coverage: result.coverage,
        candles: result.candles.length, swaps: result.trades.length, firstReceipt: result.trades[0].signature });
    } catch (error) {
      failures.push({ mint: seed.mint, ...safe(error) });
      emit("SERIES_FAILED", failures.at(-1));
    }
    // The third distinct series is not a substitute for repairing the original
    // unsupported receipt. Always inspect the known failing candidate first.
    if (results.length >= 3 && seeds.indexOf(seed) >= 2) break;
  }
  store.close(); store = storeAt(path);
  const distinct = new Set(results.map(row => row.market.pool)).size === results.length &&
    new Set(results.map(row => row.mint)).size === results.length;
  const persistent = results.length >= 3 && distinct &&
    results.every(row => {
      // Compare persisted data, independent of freshness at reopen.
      const snap = store.snapshot(row.mint, "5m");
      return snap && JSON.stringify({
        mint: row.mint, market: snap.market, spot: snap.spot, candles: snap.candles, coverage: snap.coverage,
        trades: store.trades(row.mint, Number.MAX_SAFE_INTEGER), proof: store.proof(row.mint), cursor: store.get(`sync:${row.mint}`),
      }) === JSON.stringify(row);
    });
  const originalIdentified = blockerCandidates.includes(originalPool);
  const accepted = originalIdentified && originalResolved && persistent && results.some(row => row.mint === TROLL) &&
    results.some(row => row.mint === original.mint) && results.some(row => row.mint === seeds[1].mint) &&
    results.filter(row => row.market.tokenProgram === String(TOKEN_2022)).length >= 2;
  emit("FOCUSED_ACCEPTANCE", { originalIdentified, originalResolved, independentMarkets: results.length,
    token2022Series: results.filter(row => row.market.tokenProgram === String(TOKEN_2022)).length,
    persistentIsolation: persistent, markets: results.map(row => row.mint), failures,
    accepted });
  if (!accepted) process.exitCode = 1;
  }
} catch (error) {
  emit("BLOCKED", safe(error)); process.exitCode = 1;
} finally {
  if (start) {
    const end = governor.status();
    emit("USAGE_ESTIMATE", { reads, maxReads, sharedCalls: end.calls-start.calls,
      sharedCredits: end.credits-start.credits, remaining: end.remaining });
  }
  store?.close(); governor?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
}
