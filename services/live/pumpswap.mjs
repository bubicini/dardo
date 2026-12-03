import { PublicKey, SystemProgram } from "@solana/web3.js";
import { PRICE_MAX } from "../../packages/sdk/quote.ts";

// Wire layouts and migration seeds from pump-public-docs e244b35ba70864c029411e81ed1bbd4dee4d2926.
export const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
export const AMM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
export const WSOL = new PublicKey("So11111111111111111111111111111111111111112");
export const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const POOL = Buffer.from([241,154,109,4,17,177,109,188]);
const MIGRATE = Buffer.from([155,234,231,146,236,158,162,30]);

function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

function pda(program, prefix, ...keys) {
  return PublicKey.findProgramAddressSync([Buffer.from(prefix), ...keys], program);
}

export function canonicalPool(base) {
  check(!base.equals(WSOL) && !base.equals(SystemProgram.programId), "invalid-base");
  const [creator] = pda(PUMP, "pool-authority", base.toBuffer());
  const [pool, bump] = pda(AMM, "pool", Buffer.alloc(2), creator.toBuffer(), base.toBuffer(), WSOL.toBuffer());
  const vault = mint => PublicKey.findProgramAddressSync([pool.toBuffer(), TOKEN.toBuffer(), mint.toBuffer()], ATA)[0];
  const [global] = pda(AMM, "global_config");
  return { base, pool, bump, creator, baseVault: vault(base), quoteVault: vault(WSOL), global };
}

function account(account, owner, bytes) {
  check(account && !account.executable && account.owner.equals(owner)
    && Buffer.isBuffer(account.data) && account.data.length >= bytes, "wrong-account");
  return account.data;
}

function tokenAmount(info, mint, pool, native) {
  const data = account(info, TOKEN, 165);
  check(data.length === 165 && data.subarray(0, 32).equals(mint.toBuffer())
    && data.subarray(32, 64).equals(pool.toBuffer()) && data[108] === 1
    && data.readUInt32LE(72) === 0 && data.readUInt32LE(129) === 0
    && data.readUInt32LE(109) === Number(native), "invalid-vault");
  const amount = data.readBigUInt64LE(64);
  if (native) {
    check(Number.isSafeInteger(info.lamports)
      && BigInt(info.lamports) >= amount + data.readBigUInt64LE(113), "unbacked-wsol");
  }
  return amount;
}

export function decodeSnapshot(expected, [poolInfo, baseInfo, quoteInfo, baseVault, quoteVault, configInfo]) {
  const data = account(poolInfo, AMM, 243);
  const config = account(configInfo, AMM, 57);
  const mint = account(baseInfo, TOKEN, 82);
  const quote = account(quoteInfo, TOKEN, 82);
  check(data.subarray(0, 8).equals(POOL) && data[8] === expected.bump && data.readUInt16LE(9) === 0
    && [[11, expected.creator], [43, expected.base], [75, WSOL], [139, expected.baseVault], [171, expected.quoteVault]]
      .every(([offset, key]) => data.subarray(offset, offset + 32).equals(key.toBuffer()))
    && data.readBigUInt64LE(203) > 0n, "noncanonical-pool");
  // Missing appended fields use the upstream zero defaults.
  // Pool IDL: creator_fee_bps ends at 269, then two bools at 269/270,
  // protocol_fees at 271 and creator_fees at 279; known fields end at 287.
  check(data.length <= 512 && data.subarray(287).every(byte => byte === 0), "unsupported-pool-layout");
  const extended = Buffer.alloc(287);
  data.copy(extended, 0, 0, 287);
  const virtual = (extended.readBigInt64LE(253) << 64n) | extended.readBigUInt64LE(245);
  const accrued = extended.readBigUInt64LE(271) + extended.readBigUInt64LE(279);
  check(virtual <= 0n && extended.subarray(243, 245).every(byte => byte === 0)
    && extended.subarray(261, 271).every(byte => byte === 0), "unsupported-pool-mode");
  check(config.subarray(0, 8).equals(Buffer.from([149,8,156,202,160,252,176,217]))
    && (config[56] & 24) === 0, "swaps-disabled");
  check(mint.length === 82 && quote.length === 82 && mint[45] === 1 && quote[45] === 1
    && mint[44] <= 9 && quote[44] === 9 && mint.readUInt32LE(0) === 0
    && mint.readUInt32LE(46) === 0, "unsupported-mint");
  const base = tokenAmount(baseVault, expected.base, expected.pool, false);
  const sol = tokenAmount(quoteVault, WSOL, expected.pool, true);
  check(base >= 1_000_000n && sol > 0n, "empty-or-dust-reserves");
  const effective = sol + virtual;
  const physical = sol - accrued;
  check(effective > 0n && physical > 0n, "unbacked-quote-reserve");
  const mark = effective * 10n ** BigInt(9 + mint[44]) / base;
  // Floor of 49 bps of quote reserves is below both fee-free one-percent
  // curve movements. Excludes fee top-ups, flash liquidity and auxiliary pools.
  const depth = (effective < physical ? effective : physical) * 49n / 10_000n;
  check(mark > 0n && mark <= PRICE_MAX && depth > 0n, "out-of-range-price-or-depth");
  return { mark, depth, base, sol, decimals: mint[44] };
}

export function migrationTime(tx, expected) {
  check(tx && tx.meta && !tx.meta.err && Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0, "invalid-migration");
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
  const found = message.compiledInstructions.some(ix => {
    const key = i => keys.get(ix.accountKeyIndexes[i]);
    return keys.get(ix.programIdIndex)?.equals(PUMP)
      && Buffer.from(ix.data).subarray(0, 8).equals(MIGRATE)
      && key(2)?.equals(expected.base)
      && key(9)?.equals(expected.pool)
      && tx.meta.preBalances[ix.accountKeyIndexes[9]] === 0
      && tx.meta.postBalances[ix.accountKeyIndexes[9]] > 0;
  });
  check(found, "migration-proof-mismatch");
  return BigInt(tx.blockTime);
}

export async function observe(source, expected, minContextSlot) {
  const keys = [expected.pool, expected.base, WSOL, expected.baseVault, expected.quoteVault, expected.global];
  const { context, value } = await source.snapshot(keys, minContextSlot);
  const timestamp = await source.blockTime(context.slot);
  check(Number.isSafeInteger(timestamp) && timestamp > 0, "missing-source-time");
  return { ...decodeSnapshot(expected, value), sourceSlot: BigInt(context.slot), timestamp: BigInt(timestamp) };
}
