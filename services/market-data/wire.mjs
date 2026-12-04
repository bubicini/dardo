import { utils } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { AMM, PUMP, WSOL, TOKEN, canonicalPool } from "../live/pumpswap.mjs";

export const TROLL = "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
export const TROLL_MIGRATION = "3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ";
export const INTERVALS = Object.freeze({ "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1D": 86400 });
export const IDL_REVISION = "e244b35ba70864c029411e81ed1bbd4dee4d2926";
const reconciledRevision = {
  slot: 471854493,
  payloadSha: "c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722",
};
// Wire constants reviewed against Pump's public IDL at IDL_REVISION.
const discriminators = new Map([
  [[102,6,61,18,1,218,235,234], "buy"], [[198,46,21,82,180,217,232,112], "buy"],
  [[194,171,28,70,104,77,91,47], "buy"], [[184,23,238,97,103,197,211,61], "buy"],
  [[51,230,133,164,1,127,131,173], "sell"], [[93,246,130,60,231,233,64,178], "sell"],
].map(([bytes, side]) => [Buffer.from(bytes).toString("hex"), side]));
const eventTags = { buy: Buffer.from([103,244,82,31,44,245,119,119]), sell: Buffer.from([62,47,55,10,165,3,220,42]) };
const eventCpi = Buffer.from("e445a52e51cb9a1d", "hex");
const eventAuthority = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], AMM)[0].toBase58();
const migrations = [
  { tag: Buffer.from([155,234,231,146,236,158,162,30]), mint: 2, pool: 9, quote: 14, amm: 8 },
  { tag: Buffer.from([187,203,18,31,206,237,254,41]), mint: 2, pool: 10, quote: 3, amm: 9 },
];
const optionalTail = new Set([0, 16, 32, 48, 49, 57, 73, 81]);
const metadataProgram = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const amm = AMM.toBase58();
const wsol = WSOL.toBase58();
const tokenProgram = TOKEN.toBase58();
const tagFor = name => createHash("sha256").update(`global:${name}`).digest("hex").slice(0, 16);
const directBuyNames = ["buy", "buy_exact_quote_in", "buy_v2", "buy_exact_quote_in_v2"];
const multiHop = tagFor("multi_hop_swap");
const nonSwaps = new Set(["create_pool", "deposit", "withdraw", "extend_account", "migrate_pool_coin_creator", "set_coin_creator",
  "admin_cto_pool", "toggle_boost", "toggle_cashback_enabled", "toggle_mayhem_mode", "sweep_creator_fee", "sweep_protocol_fee"].map(tagFor));

export function assert(condition, code) {
  if (!condition) throw new Error(code);
}
export function asAddress(value) {
  try {
    if (typeof value === "string" && value.length <= 44 && new PublicKey(value).toBase58() === value) return value;
  } catch { /* Invalid base58. */ }
  return null;
}

function walk(tx) {
  assert(tx?.meta && !tx.meta.err && Array.isArray(tx.meta.innerInstructions), "unsupported-receipt");
  assert(tx.version === undefined || ["legacy", 0, 1].includes(tx.version), "unsupported-transaction-version");
  const staticKeys = tx.transaction.message.accountKeys;
  const loaded = [...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  assert(!loaded.length || tx.version === 0 || tx.version === undefined, "unsupported-transaction-lookup");
  const keys = [...staticKeys, ...loaded];
  const unpack = ix => {
    assert(keys[ix.programIdIndex] && Array.isArray(ix.accounts) && ix.accounts.every(i => keys[i]), "invalid-instruction-index");
    return { program: keys[ix.programIdIndex], accounts: ix.accounts.map(i => keys[i]), indices: ix.accounts,
      data: Buffer.from(utils.bytes.bs58.decode(ix.data)), depth: ix.stackHeight };
  };
  const children = new Map(tx.meta.innerInstructions.map(group => [group.index, group.instructions]));
  return tx.transaction.message.instructions.flatMap((ix, outer) => [
    { ...unpack(ix), outer, inner: -1, depth: 1 },
    ...(children.get(outer) ?? []).map((child, inner) => ({ ...unpack(child), outer, inner })),
  ]);
}

export function migrationProof(tx, signature) {
  if (tx?.meta?.err) return [];
  assert(tx?.transaction?.signatures?.[0] === signature && Number.isSafeInteger(tx.slot) &&
    Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0, "invalid-migration-receipt");
  return walk(tx).flatMap(ix => {
    if (ix.program !== PUMP.toBase58()) return [];
    const layout = migrations.find(item => ix.data.subarray(0, 8).equals(item.tag));
    if (!layout || ix.accounts[layout.amm] !== amm || ix.accounts[layout.quote] !== wsol) return [];
    if (!asAddress(ix.accounts[layout.mint]) || ix.accounts[layout.mint] === wsol) return [];
    const expected = canonicalPool(new PublicKey(ix.accounts[layout.mint]));
    const index = ix.indices[layout.pool];
    if (ix.accounts[layout.pool] !== expected.pool.toBase58() || tx.meta.preBalances[index] !== 0 ||
        !(tx.meta.postBalances[index] > 0)) return [];
    return [{ mint: expected.base.toBase58(), pool: expected.pool.toBase58(), signature, slot: tx.slot, time: tx.blockTime }];
  });
}

function reconciledAmounts(payload, side, target, base, quote) {
  const accounts = target.parent.accounts;
  const [user, userBase, userQuote, poolBase, poolQuote] = [1, 5, 6, 7, 8].map(i => accounts[i]);
  const key = i => new PublicKey(payload.subarray(i, i + 32)).toBase58();
  assert(new Set([userBase, userQuote, poolBase, poolQuote]).size === 4 && key(176) === userBase && key(208) === userQuote,
    "swap-cpi-account-mismatch");
  assert(!target.nestedTokenCalls.some(ix => [poolBase, poolQuote, userQuote].some(account => ix.accounts.includes(account))),
    "ambiguous-swap-cpi");
  const flows = [0n, 0n, 0n];
  for (const ix of target.tokenCalls) {
    const opcode = ix.data[0];
    const checked = opcode === 12;
    const [from, to, signer] = [ix.accounts[0], ix.accounts[checked ? 2 : 1], ix.accounts[checked ? 3 : 2]];
    const touched = ix.accounts.slice(0, 2 + Number(checked));
    if (![poolBase, poolQuote, userQuote].some(account => touched.includes(account))) continue;
    assert((opcode === 3 || checked) && ix.data.length === (checked ? 10 : 9) && ix.accounts.length === (checked ? 4 : 3) &&
      from !== to, "unsupported-swap-token-cpi");
    const baseLeg = from === poolBase || to === poolBase;
    if (checked) assert(ix.accounts[1] === accounts[baseLeg ? 3 : 4] && ix.data[9] === (baseLeg ? target.decimals : 9),
      "swap-cpi-mint-mismatch");
    const amount = ix.data.readBigUInt64LE(1);
    const buy = side === "buy";
    if (baseLeg) {
      assert(buy ? from === poolBase && to === userBase && signer === accounts[0] :
        from === userBase && to === poolBase && signer === user, "swap-cpi-base-direction");
      flows[0] += amount;
    } else if (from === poolQuote || to === poolQuote) {
      assert(buy ? from === userQuote && to === poolQuote && signer === user :
        from === poolQuote && to !== poolBase && to !== userBase && signer === accounts[0], "swap-cpi-quote-direction");
      flows[1] += amount;
    }
    if (from === userQuote || to === userQuote) {
      assert(buy ? from === userQuote && signer === user && to !== poolBase && to !== userBase :
        from === poolQuote && to === userQuote, "swap-cpi-user-quote-direction");
      flows[2] += amount;
    }
  }
  const [baseMoved, vaultQuoteMoved, userQuoteMoved] = flows;
  // The published prefix defines LP fees. The unknown suffix is never read.
  // Pump's SDK rounds the LP fee up and leaves it in the quote vault.
  const feeBps = payload.readBigUInt64LE(64);
  const lpFee = payload.readBigUInt64LE(72);
  const buy = side === "buy";
  const grossQuote = buy ? vaultQuoteMoved - lpFee : vaultQuoteMoved + lpFee;
  const eventVaultQuote = payload.readBigUInt64LE(96);
  const eventUserQuote = payload.readBigUInt64LE(104);
  const expectedLpFee = (grossQuote * feeBps + 9999n) / 10000n;
  if (!(baseMoved === base && vaultQuoteMoved > 0n && userQuoteMoved > 0n && grossQuote === quote &&
    eventVaultQuote === vaultQuoteMoved && eventUserQuote === userQuoteMoved &&
    feeBps < 10000n && expectedLpFee === lpFee)) {
    const error = new Error("swap-cpi-amount-mismatch");
    // Public integer amounts only, available to the private acceptance diagnostic.
    error.amountProof = Object.fromEntries(Object.entries({
      base, quote, baseMoved, vaultQuoteMoved, userQuoteMoved, grossQuote, eventVaultQuote, eventUserQuote,
      feeBps, lpFee, expectedLpFee, protocolFee: payload.readBigUInt64LE(88),
      creatorFee: payload.readBigUInt64LE(344), poolBaseBefore: payload.readBigUInt64LE(40),
      poolQuoteBefore: payload.readBigUInt64LE(48),
      ixArg1: target.parent.data.length >= 16 ? target.parent.data.readBigUInt64LE(8) : 0n,
      ixArg2: target.parent.data.length >= 24 ? target.parent.data.readBigUInt64LE(16) : 0n,
    }).map(([key, value]) => [key, String(value)]));
    error.swapSide = side;
    throw error;
  }
  return { base: baseMoved, quote: grossQuote };
}

function swapEvent(payload, side, market, user, target, receiptSlot, revision) {
  assert(payload.length >= 352, "short-swap-event");
  const key = i => new PublicKey(payload.subarray(i, i + 32)).toBase58();
  assert(key(112) === market.pool && key(144) === user, "swap-event-identity");
  let tail = 352;
  let name;
  if (side === "buy") {
    assert(payload.length >= 397 && payload[352] <= 1, "unsupported-buy-layout");
    const size = payload.readUInt32LE(393);
    assert(size > 0 && size <= 32 && 397 + size <= payload.length, "unsupported-buy-layout");
    name = payload.toString("utf8", 397, 397 + size);
    assert(directBuyNames.includes(name) || name === "multi_hop_swap", "unsupported-buy-event");
    tail = 397 + size;
  }
  const extra = payload.length - tail;
  const reconciled = extra === 89 && market.mint === TROLL && !target.multi && revision?.program === amm &&
    revision.idl === IDL_REVISION && revision.slot === reconciledRevision.slot && revision.payloadSha === reconciledRevision.payloadSha &&
    receiptSlot >= revision.slot;
  assert(optionalTail.has(extra) || reconciled, "unsupported-event-layout");
  let base = payload.readBigUInt64LE(8), quote = payload.readBigUInt64LE(56);
  assert(base > 0n && quote > 0n, "zero-swap");
  if (reconciled) {
    assert(!target.ambiguous && (!name || target.parent.data.subarray(0, 8).toString("hex") === tagFor(name)), "ambiguous-swap-cpi");
    ({ base, quote } = reconciledAmounts(payload, side, target, base, quote));
  }
  const price = quote * 10n ** BigInt(9 + market.decimals) / base;
  assert(price > 0n, "swap-below-price-resolution");
  return { base: String(base), quote: String(quote), price: String(price), side, ...(reconciled && { amountProof: "spl-cpi" }) };
}

export function decodeSwaps(tx, signature, market, order, revision) {
  if (tx?.meta?.err) return [];
  assert(tx?.transaction?.signatures?.[0] === signature && Number.isSafeInteger(tx?.slot) &&
    Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0 && Number.isSafeInteger(order) && order >= 0, "invalid-swap-receipt");
  assert(Number.isInteger(market.decimals) && market.decimals >= 0 && market.decimals <= 9, "unsupported-decimals");
  const expected = canonicalPool(new PublicKey(market.mint));
  assert(expected.pool.toBase58() === market.pool, "noncanonical-market");
  const stack = new Map();
  const swaps = new Map();
  const ambiguous = new Set();
  for (const ix of walk(tx)) {
    if (ix.inner === -1) stack.clear();
    if (!Number.isSafeInteger(ix.depth) || ix.depth < 1 || ix.depth > 16) {
      if (ix.program === amm && (ix.accounts.includes(market.pool) || ix.data.subarray(0, 8).equals(eventCpi)))
        throw new Error("missing-swap-stack-height");
      if (ix.program === tokenProgram) ambiguous.add(ix.outer);
      continue;
    }
    const parent = stack.get(ix.depth - 1);
    for (const level of stack.keys()) if (level >= ix.depth) stack.delete(level);
    stack.set(ix.depth, ix);
    if (ix.program === tokenProgram) for (const invocation of stack.values()) {
      const target = swaps.get(invocation);
      if (target && !target.multi) (invocation === parent ? target.tokenCalls : target.nestedTokenCalls).push(ix);
    }
    if (ix.program !== amm) continue;
    if (ix.data.subarray(0, 8).equals(eventCpi)) {
      const tag = ix.data.subarray(8, 16);
      const side = Object.keys(eventTags).find(kind => eventTags[kind].equals(tag));
      if (!side || ix.data.length < 160) continue;
      const pool = new PublicKey(ix.data.subarray(128, 160)).toBase58();
      if (pool !== market.pool) continue;
      const target = swaps.get(parent);
      assert(target && (!target.side || target.side === side) && (target.multi || !target.events.length) &&
        ix.accounts[0] === eventAuthority, "unmatched-swap-event");
      target.events.push(ix);
      continue;
    }
    const tag = ix.data.subarray(0, 8).toString("hex");
    const side = discriminators.get(tag);
    if (tag === multiHop && ix.accounts.includes(market.pool)) {
      const remaining = ix.accounts.slice(16);
      const hop = [market.mint, wsol, market.pool, expected.baseVault.toBase58(), expected.quoteVault.toBase58()];
      assert(remaining.length % 5 === 0 && remaining.some((_, index) => index % 5 === 0 && hop.every((key, i) => remaining[index + i] === key)),
        "unsupported-hop-layout");
      swaps.set(ix, { multi: true, events: [] });
      continue;
    }
    if (ix.accounts[0] !== market.pool) continue;
    assert(side || nonSwaps.has(tag), "unreviewed-pool-instruction");
    if (!side) continue;
    const tokenIndices = ix.data[0] === 194 || ix.data[0] === 184 || ix.data[0] === 93 ? [9, 10] : [11, 12];
    assert(ix.accounts[3] === market.mint && ix.accounts[4] === wsol &&
      ix.accounts[7] === expected.baseVault.toBase58() && ix.accounts[8] === expected.quoteVault.toBase58() &&
      tokenIndices.every(i => ix.accounts[i] === tokenProgram), "swap-account-identity");
    swaps.set(ix, { side, parent: ix, decimals: market.decimals, tokenCalls: [], nestedTokenCalls: [], events: [] });
  }
  return [...swaps].flatMap(([parent, swap]) => {
    assert(swap.events.length, "swap-event-missing");
    swap.ambiguous = ambiguous.has(parent.outer);
    return swap.events.map(ix => {
      const side = ix.data.subarray(8, 16).equals(eventTags.buy) ? "buy" : "sell";
      return { ...swapEvent(ix.data.subarray(16), side, market, parent.accounts[swap.multi ? 0 : 1], swap, tx.slot, revision),
        signature, slot: tx.slot, order, time: tx.blockTime, outer: ix.outer, inner: ix.inner };
    });
  });
}

export function metadataAddress(mint) {
  return PublicKey.findProgramAddressSync([Buffer.from("metadata"), metadataProgram.toBuffer(), new PublicKey(mint).toBuffer()], metadataProgram)[0];
}
export function tokenMetadata(info, mint) {
  const fallback = { name: mint, symbol: mint.slice(0, 6) };
  if (!info?.owner.equals(metadataProgram) || info.executable) return fallback;
  const data = info.data;
  if (data.length < 73 || data[0] !== 4 || !data.subarray(33, 65).equals(new PublicKey(mint).toBuffer())) return fallback;
  try {
    let offset = 65;
    const field = max => {
      const size = data.readUInt32LE(offset);
      offset += 4;
      assert(size <= max && offset + size <= data.length, "metadata-length");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(offset, offset + size));
      offset += size;
      return text.replace(/\p{C}/gu, "").trim();
    };
    return { name: field(32) || fallback.name, symbol: field(10) || fallback.symbol };
  } catch { return fallback; }
}
