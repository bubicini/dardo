// Bounded read-only diagnostic: no decoder changes, no writes, no pin approval.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, PUMP, TOKEN, TOKEN_2022, WSOL, canonicalPool } from "../live/pumpswap.mjs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead } from "./source.mjs";
import { assert, migrationProof, TROLL, TROLL_MIGRATION } from "./wire.mjs";

const signature = "5yfWK2wo8RxfqaLQhkFVBdMJP3KoViyqJD5TqFMnscx5HuJmMY94GXGVDnyJyyuUwD6yZqx8TiXsjoFgUVnK1uDz";
const mints = [
  "FZPDhRwokFo1EtdWR9AeSdadQaVKGtV2VGkmCi3pump",
  "2XQ1n52fZkNn3k3H3DvRrQMqmmoJ2ptwZ1FQP792pump",
  "HdBK8TwVdnTnAdkUv52pQKoQ3hbmfzVfszLV7gUspump",
  "H44Vn6a4fsPbJ549r1wXqnFNVSVBrE2Rq1oiVuMJpump",
  "GkjTMB4BGMaAeNN2YWruLP3g27b6ty96wwZPqD7dYWGb",
  "BXif5N8qhpyyom99hSarFfif6B6yDQ5rikhehYVpump",
  "HCw6zpKqMKDMMdzWtXMYqRQqnVajavqjAvJrmcW5pump",
  "4aUVEyvDMnvoFz7V6imCXQVaCWtdgaTKPLPt3jwypump",
  "ANsAMz6DySYCU9wa1jr4iaUjybDPEkY441BGhTWRpump",
  "7GXgqrJbAwyuSJns1oFZ5Wnno3xnNhZc59Ti5roipump",
];
const finalized = { commitment: "finalized" };
const emit = (kind, detail) => console.log(JSON.stringify({ kind, ...detail }));
const safe = error => ({
  reason: /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : "diagnostic-failed",
  rpcCode: Number.isSafeInteger(error?.rpcCode) ? error.rpcCode : undefined,
});
const maxReads = 64;
let governor, start, reads = 0;
async function stage(name, task) {
  try { emit(name, await task()); }
  catch (error) { emit(name + "_FAILED", safe(error)); process.exitCode = 1; }
}
function keys(tx) {
  return [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? [])];
}
function instructions(tx) {
  return [...tx.transaction.message.instructions.map((ix, outer) => ({ ix, outer, inner: -1 })),
    ...tx.meta.innerInstructions.flatMap(g => g.instructions.map((ix, inner) => ({ ix, outer: g.index, inner })))];
}
async function receipt(rpc, sig, slot) {
  const tx = await rpc("getTransaction", [sig, { ...finalized, encoding: "json", maxSupportedTransactionVersion: 1 }], 2);
  assert(tx?.transaction?.signatures?.[0] === sig && tx.slot === slot && tx.meta && !tx.meta.err, "receipt-identity-mismatch");
  return tx;
}
function dataOf(account, owner) {
  assert(account && account.owner === String(owner) && !account.executable &&
    Array.isArray(account.data) && account.data[1] === "base64", "unexpected-account");
  return Buffer.from(account.data[0], "base64");
}
function extensions(data) {
  if (data.length === 82) return [];
  assert(data.length >= 166 && data[165] === 1 && data.subarray(82,165).every(b => b === 0), "invalid-token-2022-layout");
  const rows = [];
  for (let offset = 166; offset < data.length;) {
    if (data.subarray(offset).every(b => b === 0)) break;
    assert(offset + 4 <= data.length, "invalid-token-2022-layout");
    const kind = data.readUInt16LE(offset), size = data.readUInt16LE(offset + 2);
    assert(kind && !rows.some(row => row.kind === kind) && offset + 4 + size <= data.length, "invalid-token-2022-layout");
    rows.push({ kind, size }); offset += 4 + size;
  }
  return rows;
}
try {
  const token = process.env.HELIUS_API_KEY?.trim();
  assert(token && process.env.DARDO_HELIUS_BUDGET_DB, "developer-mainnet-unconfigured");
  const pins = JSON.parse(readFileSync(process.env.DARDO_SOURCE_SHADOW_PINS ?? ".dardo-data/pins.candidate.json", "utf8"));
  governor = configuredGovernor();
  start = governor.status();
  assert(start.active && start.open, "credit_budget");
  const rpc = mainnetRead(token, { take(...args) {
    if (reads >= maxReads) return "credit_budget";
    const deny = governor.take(...args);
    if (!deny) reads++;
    return deny;
  } });
  await rpc("getGenesisHash", [], 1);
  const guard = compatibility(rpc, pins), checked = await guard.check();
  emit("PROGRAMS", checked);
  await stage("EXACT_INPUT_WIRE", async () => {
    const tx = await receipt(rpc, signature, 477338976), addresses = keys(tx);
    const tag = createHash("sha256").update("global:buy_exact_quote_in").digest("hex").slice(0,16);
    const pool = String(canonicalPool(new PublicKey(TROLL)).pool);
    const matches = instructions(tx).flatMap(({ ix, outer, inner }) => {
      if (addresses[ix.programIdIndex] !== String(AMM) || addresses[ix.accounts[0]] !== pool) return [];
      const data = Buffer.from(utils.bytes.bs58.decode(ix.data));
      if (data.subarray(0,8).toString("hex") !== tag) return [];
      assert(data.length >= 24 && data.length <= 128, "unexpected-argument-size");
      return [{ outer, inner, depth: ix.stackHeight, accounts: ix.accounts.length,
        length: data.length, arg1: String(data.readBigUInt64LE(8)), arg2: String(data.readBigUInt64LE(16)),
        suffixHex: data.subarray(24).toString("hex") }];
    });
    assert(matches.length === 1, "ambiguous-exact-input-invocation");
    return { signature, slot: tx.slot, ...matches[0] };
  });
  await stage("OLD_MINT_LOOKUP_WIRE", async () => {
    const tx = await receipt(rpc, TROLL_MIGRATION, 334769623), addresses = keys(tx);
    assert(migrationProof(tx, TROLL_MIGRATION).some(p => p.mint === TROLL), "missing-reference-migration");
    const creator = String(canonicalPool(new PublicKey(TROLL)).creator);
    const migrationCalls = instructions(tx).filter(({ ix }) => addresses[ix.programIdIndex] === String(PUMP))
      .map(({ ix, outer, inner }) => ({ outer, inner, discriminator: Buffer.from(utils.bytes.bs58.decode(ix.data)).subarray(0,8).toString("hex"),
        creatorIndex: ix.accounts.findIndex(i => addresses[i] === creator), mintIndex: ix.accounts.findIndex(i => addresses[i] === TROLL) }));
    const pages = [];
    let before;
    for (let page = 0; page < 2; page++) {
      const rows = await rpc("getSignaturesForAddress", [creator, { ...finalized, minContextSlot: checked.context,
        ...(before ? { before } : {}), limit: 12 }], 3);
      assert(Array.isArray(rows) && rows.length <= 12, "invalid-history-page");
      pages.push({ count: rows.length, firstSlot: rows[0]?.slot, lastSlot: rows.at(-1)?.slot,
        containsMigration: rows.some(row => row.signature === TROLL_MIGRATION) });
      if (rows.length < 12) break;
      before = rows.at(-1).signature;
    }
    return { signature: TROLL_MIGRATION, slot: tx.slot, creator, creatorInReceipt: addresses.includes(creator), migrationCalls, pages };
  });
  for (let offset = 0; offset < mints.length; offset += 5) await stage("POOL_MODES_" + offset, async () => {
    const expected = mints.slice(offset, offset + 5).map(mint => canonicalPool(new PublicKey(mint)));
    const requested = expected.flatMap(item => [String(item.pool), String(item.base)]);
    const result = await rpc("getMultipleAccounts", [requested, { ...finalized, minContextSlot: checked.context, encoding: "base64" }], 3);
    assert(result.context.slot >= checked.context && result.value.length === requested.length, "invalid-pool-snapshot");
    return { slot: result.context.slot, pools: expected.map((item, index) => {
      try {
        const raw = dataOf(result.value[index * 2], AMM);
        assert(raw.length >= 243 && raw.length <= 512 && raw.subarray(0,8).equals(Buffer.from([241,154,109,4,17,177,109,188])) &&
          raw[8] === item.bump && raw.readUInt16LE(9) === 0 && raw.subarray(11,43).equals(item.creator.toBuffer()) &&
          raw.subarray(43,75).equals(item.base.toBuffer()) && raw.subarray(75,107).equals(WSOL.toBuffer()), "noncanonical-pool");
        const data = Buffer.alloc(287); raw.copy(data,0,0,287);
        const account = result.value[index * 2 + 1];
        assert(account && [String(TOKEN), String(TOKEN_2022)].includes(account.owner), "unsupported-mint-program");
        const mint = dataOf(account, account.owner);
        assert(mint.length >= 82, "invalid-mint-layout");
        return { mint: String(item.base), pool: String(item.pool), tokenProgram: account.owner, poolLength: raw.length,
          unknownTailNonzero: raw.subarray(287).some(b => b !== 0), mayhem: data[243], cashback: data[244],
          virtualQuote: String((data.readBigInt64LE(253) << 64n) | data.readBigUInt64LE(245)),
          creatorFeeBps: String(data.readBigUInt64LE(261)), canEditCreatorFee: data[269], holderReward: data[270],
          protocolFees: String(data.readBigUInt64LE(271)), creatorFees: String(data.readBigUInt64LE(279)),
          mintLength: mint.length, mintAuthorityPresent: mint.readUInt32LE(0) !== 0,
          freezeAuthorityPresent: mint.readUInt32LE(46) !== 0, extensions: account.owner === String(TOKEN_2022) ? extensions(mint) : [] };
      } catch (error) { return { mint: String(item.base), pool: String(item.pool), ...safe(error) }; }
    }) };
  });
  emit("PROGRAMS_RECHECK", await guard.check());
} catch (error) {
  emit("BLOCKED", safe(error)); process.exitCode = 1;
} finally {
  if (start) {
    const end = governor.status();
    emit("USAGE_ESTIMATE", { reads, maxReads, sharedCalls: end.calls - start.calls,
      sharedCredits: end.credits - start.credits, remaining: end.remaining });
  }
  governor?.close();
}
