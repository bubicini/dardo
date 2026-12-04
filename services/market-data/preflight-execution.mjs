// Read-only candidate screening. These historical pins are for shadow verification.
import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { DEFAULT_MINT } from "../../packages/sdk/market.ts";
import { AMM, PUMP, WSOL, TOKEN, TOKEN_2022, canonicalPool, observe } from "../live/pumpswap.mjs";
import { observeWindow } from "../deploy/window.mjs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";

const idl = "e244b35ba70864c029411e81ed1bbd4dee4d2926";
const authority = "7gZufwwAo17y5kg8FMyJy2phgpvv9RSdzWtdXiWHjFr8";
const referencePins = {
  [PUMP]: { idl, authority, slot: 474715515, programData: "B5MvUwXdiW1NMM6QFFD3ssPKBujD4zMohncbM73Z2BQu",
    payloadSha: "4df2b92842f6b6c0ed8e44c0834615e088c0cf362994c8b58dfdd1ce68ad266f" },
  [AMM]: { idl, authority, slot: 471854493, programData: "6naEzKeUuFh1Jeeu51NXQgr5qkXgXtc9WKNct4xynVJc",
    payloadSha: "c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722" },
};
const floor = 10_000_000_000n;
const finalized = { commitment: "finalized" };
const emit = (event, data) => console.log(JSON.stringify({ event, ...data }, (_, value) => typeof value === "bigint" ? String(value) : value));
const safe = error => /^[a-z0-9_-]{1,90}$/.test(error?.message ?? "") ? error.message : "candidate-validation-failed";
const account = raw => raw && raw.data?.[1] === "base64" ? {
  ...raw, owner: new PublicKey(raw.owner), data: Buffer.from(raw.data[0], "base64"),
} : null;

const governor = configuredGovernor();
const start = governor?.status();
const maxAttempts = 550;
let attempts = 0;
const store = storeAt(":memory:");

async function main() {
  const seeds = process.argv.slice(2);
  if (seeds.length > 8 || seeds.some(mint => mint === DEFAULT_MINT || new PublicKey(mint).toBase58() !== mint)) {
    throw new Error("invalid-mint-arguments");
  }
  const pins = process.env.DARDO_SOURCE_SHADOW_PINS
    ? JSON.parse(readFileSync(process.env.DARDO_SOURCE_SHADOW_PINS, "utf8")) : referencePins;
  const rpc = mainnetRead(process.env.HELIUS_API_KEY, governor, (...args) => {
    if (attempts >= maxAttempts) throw new Error("attempt-ceiling");
    attempts++;
    return fetch(...args);
  });
  await rpc("getGenesisHash", [], 2);
  const guard = compatibility(rpc, pins);
  const checked = await guard.check();
  const engine = sourceEngine(rpc, store, guard);
  const read = async (keys, minContextSlot, dataSlice) => {
    const result = await rpc("getMultipleAccounts", [keys.map(String), {
      ...finalized, minContextSlot, encoding: "base64", ...(dataSlice && { dataSlice }),
    }]);
    if (result.context.slot < minContextSlot || result.value.length !== keys.length) throw new Error("invalid-snapshot-context");
    return { context: result.context, value: result.value.map(account) };
  };
  const reader = { snapshot: (keys, minSlot = 0) => read(keys, Math.max(minSlot, checked.context)),
    blockTime: slot => rpc("getBlockTime", [slot]) };
  const candidates = new Map(seeds.map(mint => [mint, null]));
  let scanned = 0, highWater = 0n, token;
  if (!seeds.length) {
    // Read only canonical candidates with WSOL quote. A tiny balance slice
    // screens the theoretical upper bound before fetching complete accounts.
    for (let i = 0; i < 6; i++) {
      const result = await rpc("getProgramAccountsV2", [String(AMM), {
        ...finalized, encoding: "base64", limit: 250, ...(token && { paginationKey: token }),
        dataSlice: { offset: 43, length: 160 },
        filters: [{ memcmp: { offset: 9, bytes: "11" } }, { memcmp: { offset: 75, bytes: String(WSOL) } }],
      }], 3);
      const rows = result?.accounts;
      if (!Array.isArray(rows) || rows.length > 250) throw new Error("invalid-pool-page");
      scanned += rows.length;
      const canonical = rows.flatMap(row => {
        const data = account(row.account)?.data;
        if (data?.length !== 160) return [];
        const mint = new PublicKey(data.subarray(0, 32));
        if (mint.equals(WSOL) || String(mint) === DEFAULT_MINT) return [];
        const expected = canonicalPool(mint);
        return String(expected.pool) === row.pubkey && expected.quoteVault.toBuffer().equals(data.subarray(128, 160))
          ? [expected] : [];
      });
      for (let j = 0; j < canonical.length; j += 100) {
        const group = canonical.slice(j, j + 100);
        const { value } = await read(group.map(row => row.quoteVault), checked.context, { offset: 64, length: 8 });
        value.forEach((raw, index) => {
          if (!raw?.owner.equals(TOKEN) || raw.data.length !== 8) return;
          const depthCeiling = raw.data.readBigUInt64LE() * 49n / 10_000n;
          if (depthCeiling > highWater) highWater = depthCeiling;
          if (depthCeiling >= floor) candidates.set(String(group[index].base), depthCeiling);
        });
      }
      if (!result.paginationKey || token === result.paginationKey) break;
      token = result.paginationKey;
    }
  }
  emit("SCREEN", { scanned, depthUpperBound: highWater, shortlisted: candidates.size, context: checked.context });
  const shortlist = [...candidates].sort((a, b) => (a[1] ?? 0n) === (b[1] ?? 0n) ? 0 : (b[1] ?? 0n) > (a[1] ?? 0n) ? 1 : -1).slice(0, 8);
  let windowStarted = false;
  for (const [mint] of shortlist) {
    try {
      const key = new PublicKey(mint);
      const { value: [mintInfo] } = await read([key], checked.context);
      if (!mintInfo || ![TOKEN, TOKEN_2022].some(program => program.equals(mintInfo.owner))) throw new Error("unsupported-mint-program");
      const expected = canonicalPool(key, mintInfo.owner);
      const sample = await observe(reader, expected, checked.context, { standardOnly: true });
      if (sample.depth < floor) {
        emit("EXCLUDED", { mint, reason: "depth", depth: sample.depth });
        continue;
      }
      const market = await engine.resolve(mint, { referenceSeed: false });
      const proof = store.proof(mint);
      if (!market || !proof || market.pool !== String(expected.pool)) throw new Error("migration-proof-unavailable");
      const age = sample.timestamp - BigInt(proof.time);
      if (age < 3600n) {
        emit("EXCLUDED", { mint, reason: "age", age, depth: sample.depth });
        continue;
      }
      emit("WINDOW_STARTED", { mint, pool: expected.pool.toBase58(), depth: sample.depth, age, migration: proof.signature });
      // One bounded live window per invocation. Re-run with an explicit mint
      // for another shortlisted candidate.
      windowStarted = true;
      const window = await observeWindow(reader, expected, { standardOnly: true, pollMs: 2200 });
      await guard.check();
      const tier = age >= 21600n && window.volatilityBps <= 300 &&
        BigInt(window.minDepthLamports) >= 50_000_000_000n ? 10 : 5;
      emit("SOURCE_CANDIDATE", { mint, pool: String(expected.pool), migration: proof.signature, createdAt: proof.time,
        tokenProgram: String(mintInfo.owner), tier, window, requiresRegistrationAndCapital: true });
      return;
    } catch (error) {
      emit("EXCLUDED", { mint, reason: safe(error), rpcCode: error.rpcCode });
      if (windowStarted) break;
    }
  }
  emit("NO_CANDIDATE", { screened: shortlist.length });
}
try {
  await main();
} catch (error) {
  emit("BLOCKED", { reason: safe(error), rpcCode: error.rpcCode });
  process.exitCode = 1;
} finally {
  store.close();
  const end = governor?.status();
  emit("USAGE_ESTIMATE", { attempts, maxAttempts, calls: end && end.calls - start.calls,
    credits: end && end.credits - start.credits, remaining: end?.remaining });
}
