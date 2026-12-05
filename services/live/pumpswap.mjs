import { utils } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { PRICE_MAX } from "../../packages/sdk/quote.ts";

// Wire layouts and migration seeds from pump-public-docs e244b35ba70864c029411e81ed1bbd4dee4d2926.
export const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
export const AMM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
export const WSOL = new PublicKey("So11111111111111111111111111111111111111112");
export const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const POOL = Buffer.from([241,154,109,4,17,177,109,188]);
export const MIGRATION_LAYOUTS = Object.freeze([
  Object.freeze({ tag: "9beae792ec9ea21e", mint: 2, pool: 9, quote: 14, amm: 8 }),
  Object.freeze({ tag: "bbcb121fceedfe29", mint: 2, pool: 10, quote: 3, amm: 9 }),
]);

function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

function pda(program, prefix, ...keys) {
  return PublicKey.findProgramAddressSync([Buffer.from(prefix), ...keys], program);
}

export function associatedToken(owner, mint, program = TOKEN) {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA)[0];
}

export function canonicalPool(base, baseProgram = TOKEN) {
  check(!base.equals(WSOL) && !base.equals(SystemProgram.programId), "invalid-base");
  const [creator] = pda(PUMP, "pool-authority", base.toBuffer());
  const [pool, bump] = pda(AMM, "pool", Buffer.alloc(2), creator.toBuffer(), base.toBuffer(), WSOL.toBuffer());
  const [global] = pda(AMM, "global_config");
  return { base, baseProgram, pool, bump, creator, baseVault: associatedToken(pool, base, baseProgram),
    quoteVault: associatedToken(pool, WSOL), global };
}

function account(account, owner, bytes) {
  check(account && !account.executable && account.owner.equals(owner)
    && Buffer.isBuffer(account.data) && account.data.length >= bytes, "wrong-account");
  return account.data;
}

// SPL Token-2022's extension envelope starts at Account::LEN (165),
// including for mints. Only display metadata and immutable vault ownership
// preserve the token amount/authority semantics required here.
function extensions(data, size, type) {
  if (data.length === size) return new Map();
  check(data.length >= 166 && data[165] === type &&
    data.subarray(size, 165).every(byte => byte === 0), "invalid-token-2022-layout");
  const result = new Map();
  let offset = 166;
  while (offset < data.length) {
    const key = data.length - offset >= 2 ? data.readUInt16LE(offset) : 0;
    if (key === 0) {
      check(data.subarray(offset).every(byte => byte === 0), "invalid-token-2022-layout");
      break;
    }
    check(offset + 4 <= data.length && !result.has(key), "invalid-token-2022-layout");
    const end = offset + 4 + data.readUInt16LE(offset + 2);
    check(end <= data.length, "invalid-token-2022-layout");
    result.set(key, data.subarray(offset + 4, end));
    offset = end;
  }
  return result;
}

export function mint2022Metadata(info, base) {
  const data = account(info, TOKEN_2022, 82);
  const entries = extensions(data, 82, 1);
  for (const [kind, bytes] of entries) {
    // MetadataPointer (18) and TokenMetadata (19) cannot intercept a transfer.
    // An external pointer is never followed. Embedded metadata must bind to this mint.
    check(kind === 18 || kind === 19, `unsupported-token-2022-mint-extension-${kind}`);
    check(kind === 18 ? bytes.length === 64 :
      bytes.length >= 76 && bytes.subarray(32, 64).equals(base.toBuffer()), "invalid-token-2022-metadata");
  }
  const pointer = entries.get(18);
  return !pointer || pointer.subarray(32).equals(base.toBuffer()) ? entries.get(19) : undefined;
}

function tokenAmount(info, mint, pool, native, program = TOKEN) {
  const data = account(info, program, 165);
  if (program.equals(TOKEN_2022)) {
    for (const [kind, bytes] of extensions(data, 165, 2))
      check(kind === 7 && bytes.length === 0, `unsupported-token-2022-vault-extension-${kind}`);
  } else check(data.length === 165, "invalid-vault");
  check(data.subarray(0, 32).equals(mint.toBuffer())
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

export function decodeSnapshot(expected, values) {
  return decodePoolSnapshot(expected, values, false);
}

// Observation only: sourceEngine must verify the exact reviewed AMM revision.
// Never use this entry point for the signed price relay or risk admission.
export function decodeExecutionSnapshot(expected, values) {
  return decodePoolSnapshot(expected, values, false, true);
}

export function decodeObservationSnapshot(expected, values) {
  return decodePoolSnapshot(expected, values, true);
}

function decodePoolSnapshot(expected, [poolInfo, baseInfo, quoteInfo, baseVault, quoteVault, configInfo], observationOnly, standardOnly = false) {
  const data = account(poolInfo, AMM, 243);
  const config = account(configInfo, AMM, 57);
  const baseProgram = expected.baseProgram ?? TOKEN;
  const mint = account(baseInfo, baseProgram, 82);
  const embeddedMetadata = baseProgram.equals(TOKEN_2022) ? mint2022Metadata(baseInfo, expected.base) : undefined;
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
  const boosted = virtual + accrued > 0n;
  check(!standardOnly || !boosted, "unsupported-pool-mode");
  check((virtual <= 0n || (observationOnly && boosted && data.length >= 287))
    && extended.subarray(243, 245).every(byte => byte === 0)
    && extended.subarray(261, 271).every(byte => byte === 0), "unsupported-pool-mode");
  check(config.subarray(0, 8).equals(Buffer.from([149,8,156,202,160,252,176,217]))
    && (config[56] & 24) === 0, "swaps-disabled");
  check((baseProgram.equals(TOKEN_2022) || mint.length === 82) && quote.length === 82 && mint[45] === 1 && quote[45] === 1
    && mint[44] <= 9 && quote[44] === 9 && mint.readUInt32LE(0) === 0
    && mint.readUInt32LE(46) === 0, "unsupported-mint");
  const base = tokenAmount(baseVault, expected.base, expected.pool, false, baseProgram);
  const sol = tokenAmount(quoteVault, WSOL, expected.pool, true);
  check(base >= 1_000_000n && sol > 0n, "empty-or-dust-reserves");
  const effective = sol + virtual;
  const physical = sol - accrued;
  check(effective > 0n && physical > 0n, "unbacked-quote-reserve");
  if (observationOnly) check(effective <= 0xffffffffffffffffn, "out-of-range-price-or-depth");
  const mark = effective * 10n ** BigInt(9 + mint[44]) / base;
  // Floor of 49 bps of quote reserves is below both fee-free one-percent
  // curve movements. Excludes fee top-ups, flash liquidity and auxiliary pools.
  const depth = (effective < physical ? effective : physical) * 49n / 10_000n;
  check(mark > 0n && mark <= PRICE_MAX && depth > 0n, "out-of-range-price-or-depth");
  return { mark, depth, base, sol, decimals: mint[44],
    ...(observationOnly && { poolMode: boosted ? "boosted-observation" : "standard-observation" }),
    ...(embeddedMetadata && { embeddedMetadata }) };
}

export function migrationTime(tx, expected) {
  check(tx && tx.meta && !tx.meta.err && Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0, "invalid-migration");
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
  const inspect = (programIdIndex, indices, data) => {
    const key = i => keys.get(indices[i]);
    if (!keys.get(programIdIndex)?.equals(PUMP)) return false;
    const layout = MIGRATION_LAYOUTS.find(l => Buffer.from(data).subarray(0,8).toString("hex") === l.tag);
    if (!layout || indices.length <= Math.max(layout.pool, layout.quote, layout.amm, layout.mint)) return false;
    const index = indices[layout.pool];
    return key(layout.mint)?.equals(expected.base) && key(layout.pool)?.equals(expected.pool)
      && key(layout.quote)?.equals(WSOL) && key(layout.amm)?.equals(AMM)
      && tx.meta.preBalances[index] === 0 && tx.meta.postBalances[index] > 0;
  };
  const found = message.compiledInstructions.some(ix => inspect(ix.programIdIndex, ix.accountKeyIndexes, ix.data))
    || (tx.meta.innerInstructions ?? []).some(group =>
      group.instructions.some(ix => inspect(ix.programIdIndex, ix.accounts, utils.bytes.bs58.decode(ix.data))));
  check(found, "migration-proof-mismatch");
  return BigInt(tx.blockTime);
}

export async function observe(source, expected, minContextSlot, { standardOnly = false } = {}) {
  const keys = [expected.pool, expected.base, WSOL, expected.baseVault, expected.quoteVault, expected.global];
  const { context, value } = await source.snapshot(keys, minContextSlot);
  const timestamp = await source.blockTime(context.slot);
  check(Number.isSafeInteger(timestamp) && timestamp > 0, "missing-source-time");
  return { ...(standardOnly ? decodeExecutionSnapshot : decodeSnapshot)(expected, value), sourceSlot: BigInt(context.slot), timestamp: BigInt(timestamp) };
}
