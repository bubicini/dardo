// Read-only, fixed-scope evidence for the two owner-observed H5.3h exclusions.
import { PublicKey } from "@solana/web3.js";
import { AMM, canonicalPool } from "../live/pumpswap.mjs";
import { configuredGovernor } from "./governor.mjs";
import { mainnetRead } from "./source.mjs";
import { assert, TROLL, walk } from "./wire.mjs";

const argumentReceipts = [
  { signature: "2rcEd9HLFR1EDkn86hxAwJbCtjomEiJLJQo5gHKM7tHccMPKtUpvKjnTDriGjFvjyA6uoSCVuHsTY1XSaHhns1JC", slot: 477869588 },
  { signature: "jWwP9AhkMemcQinqevr8vnBykEKv8oxAkQot9jbaYcp7ZU8tpKJBen1ikZ5ivHSJUVqWmFrtQVHwWifC6MnmqBJ", slot: 477863926 },
];
const amountReceipt = { signature:"2PBa54BS5LMr6WpgWd7uRKU14onRfXAN7zrE5ESoofTERJjSR4BF4YiVUu9m1uNxrmWUrtuyi4MXoc5ga1V3QzFU", slot:477611622 };
const batchReceipts=[{signature:"4inTJ3rhW5hvq6eyMxPNscLdxZpiUv3STN4GX3WuegaDM24Tzz2XkjC7DzfnLaKzpnXxLbQatSx3uhKsQQ2XwTKZ",slot:477513439},{signature:"5NJJdKeRxmcYNY9xxNnFdkk87Hvs3C1PBaJ9CfYx5uyARCsPFwxKzrihnbRw6hZXeCVuzmhBcqM6tsFwsyWWMeWs",slot:477119354}];
const pool = canonicalPool(new PublicKey(TROLL)).pool.toBase58();
const emit = (kind, fields) => console.log(JSON.stringify({ kind, ...fields, executionAuthorized: false }));
let governor, reads = 0;
try {
  assert(process.env.DARDO_PRIVATE_RPC === "1", "private-rpc-required");
  assert(process.argv.length===2 || (process.argv.length===3 && ["amount","amount-batch"].includes(process.argv[2])),"invalid-diagnostic-mode");
  const receipts=process.argv[2]==="amount-batch"?batchReceipts:process.argv[2]==="amount"?[amountReceipt]:argumentReceipts;
  governor = configuredGovernor();
  assert(governor?.status().open, "credit_budget");
  // Count actual governor-admitted requests including retries, not just logical calls.
  const bounded = { take(...args) {
    if (reads >= 9) return "credit_budget";
    const denied = governor.take(...args);
    if (!denied) reads++;
    return denied;
  } };
  const rpc = mainnetRead(process.env.HELIUS_API_KEY, bounded);
  await rpc("getGenesisHash", [], 4);
  for (const expected of receipts) {
    const tx = await rpc("getTransaction", [expected.signature, {
      commitment: "finalized", encoding: "json", maxSupportedTransactionVersion: 1,
    }], 4);
    assert(tx && tx.slot === expected.slot && tx.transaction?.signatures?.[0] === expected.signature &&
      tx.meta?.err === null, "excluded-receipt-identity");
    const instructions = walk(tx);
    const matching = instructions.filter(ix => ix.program === AMM.toBase58() && ix.accounts.includes(pool));
    assert(matching.length > 0, "excluded-receipt-pool-unavailable");
    const outer = new Set(matching.map(ix => ix.outer));
    const relevant = instructions.filter(ix => outer.has(ix.outer));
    assert(relevant.length <= 256 && relevant.every(ix => ix.data.length <= 4096 && ix.accounts.length <= 256),
      "excluded-receipt-evidence-bound");
    emit("H53H_EXCLUDED_RECEIPT_LAYOUT", {
      ...expected, time: tx.blockTime, pool,
      instructions: relevant.map(ix => ({
        outer: ix.outer, inner: ix.inner, depth: ix.depth ?? null, program: ix.program,
        accounts: ix.accounts, bytes: ix.data.length, dataHex: ix.data.toString("hex"),
      })),
    });
  }
  emit("H53H_EXCLUDED_RECEIPTS_READ", { receipts: receipts.length, rpcRequests: reads });
} catch (error) {
  const reason = /^[a-z0-9_-]{1,100}$/.test(error?.message ?? "") ? error.message : "history-diagnostic-failed";
  emit("H53H_EXCLUDED_RECEIPTS_BLOCKED", { reason, rpcCode: Number.isSafeInteger(error?.rpcCode) ? error.rpcCode : undefined, rpcRequests: reads });
  process.exitCode = 1;
} finally { governor?.close(); }
