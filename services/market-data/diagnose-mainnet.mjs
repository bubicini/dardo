// Bounded read-only diagnostic. Never print credentials, URLs or raw receipts.
import { readFileSync } from "node:fs";
import { utils } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { AMM, canonicalPool } from "../live/pumpswap.mjs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { TROLL, decodeSwaps } from "./wire.mjs";

const governor = configuredGovernor();
const store = storeAt(":memory:");
const pins = JSON.parse(readFileSync(".dardo-data/pins.candidate.json", "utf8"));
const pool = canonicalPool(new PublicKey(TROLL)).pool.toBase58();
const token = process.env.HELIUS_API_KEY;
const emit = (kind, detail) => console.log(JSON.stringify({ kind, ...detail }));
const safeError = error => ({
  reason: /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : error?.name,
  source: String(error?.stack).match(/(?:source|wire|store|pumpswap|governor)\.mjs:\d+:\d+/g),
});
const rpc = mainnetRead(token, governor, async (url, options) => {
  const { method, params } = JSON.parse(options.body);
  const res = await fetch(url, options);
  // Only examine transaction responses, never executable payloads.
  if (method === "getTransaction" && res.ok) {
    const copy = res.clone();
    // Enforce the same response bound as the regular reader.
    const reader = copy.body.getReader();
    const parts = [];
    let count = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        count += value.length;
        if (count > 3_000_000) break;
        parts.push(value);
      }
      if (count <= 3_000_000) {
        const row = JSON.parse(Buffer.concat(parts, count).toString("utf8"));
        if (row.error) {
          const msg = String(row.error.message ?? "").replaceAll(token, "[redacted]");
          emit("RPC_ERROR", { method, signature: params[0], code: row.error.code,
            message: /^[A-Za-z0-9 ,.:;()_+\-\[\]]{1,240}$/.test(msg) ? msg : "redacted" });
        }
      }
    } finally { void reader.cancel().catch(() => {}); }
  }
  return res;
});
const engine = sourceEngine(rpc, store, compatibility(rpc, pins));
function inspect(tx, signature) {
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? [])];
  for (const group of tx.meta.innerInstructions ?? []) for (const [inner, ix] of group.instructions.entries()) {
    if (keys[ix.programIdIndex] !== AMM.toBase58()) continue;
    const data = Buffer.from(utils.bytes.bs58.decode(ix.data));
    if (data.length < 160 || data.subarray(0, 8).toString("hex") !== "e445a52e51cb9a1d") continue;
    if (new PublicKey(data.subarray(128,160)).toBase58() !== pool) continue;
    const tag = data.subarray(8,16).toString("hex");
    const side = tag === "67f4521f2cf57777" ? "buy" : tag === "3e2f370aa503dc2a" ? "sell" : "other";
    const payload = data.subarray(16);
    const nameLength = side === "buy" && payload.length >= 397 ? payload.readUInt32LE(393) : 0;
    const prefix = side === "buy" ? 397 + nameLength : 352;
    const tail = payload.subarray(prefix);
    emit("EVENT_LAYOUT", { signature, slot: tx.slot, outer: group.index, inner, side, payloadBytes: payload.length,
      tailBytes: payload.length - prefix, name: side === "buy" && nameLength <= 32 ?
        payload.toString("utf8", 397, prefix).replace(/[^a-z0-9_]/g,"?") : undefined,
      // Public numeric event suffix only. Needed to compare against pinned IDL.
      tailHex: tail.length <= 160 ? tail.toString("hex") : undefined });
  }
}
try {
  await rpc("getGenesisHash", [], 1);
  await engine.verify();
  const market = await engine.resolve(TROLL);
  if (!market) throw new Error("missing-troll-migration");
  emit("MARKET", { mint: market.mint, pool: market.pool, decimals: market.decimals });
  try { emit("DISCOVERY", { result: await engine.discover() }); }
  catch (error) { emit("DISCOVERY_FAILED", safeError(error)); }
  const rows = await rpc("getSignaturesForAddress", [pool, { commitment: "finalized", limit: 12 }], 2);
  let successful = 0, failed = 0, swaps = 0;
  for (const row of rows) {
    if (row.err) continue;
    try {
      const tx = await rpc("getTransaction", [row.signature, { commitment: "finalized", encoding: "json", maxSupportedTransactionVersion: 0 }], 2);
      if (!tx || tx.slot !== row.slot) throw new Error("missing-finalized-receipt");
      // Zero is used only to inspect decoding, never persisted as block order.
      try {
        const events = decodeSwaps(tx, row.signature, market, 0);
        successful++; swaps += events.length;
      } catch (error) {
        failed++;
        emit("SWAP_DECODE_FAILED", { signature: row.signature, slot: row.slot, ...safeError(error) });
        inspect(tx, row.signature);
      }
    } catch (error) { failed++; emit("RECEIPT_FAILED", { signature: row.signature, ...safeError(error) }); }
  }
  emit("SAMPLE", { examined: rows.length, successful, failed, swaps });
} catch (error) { emit("BLOCKED", safeError(error)); process.exitCode = 1; }
finally { emit("USAGE", governor.status()); store.close(); governor.close(); }
