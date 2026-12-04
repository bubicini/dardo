// Read-only: recover a bounded set of operator-supplied Devnet receipts.
import { helius, requireCluster } from "../live/runtime.mjs";
import { tradeFact } from "../../apps/web/app/r07/live/history-receipt.ts";
import { closedPositions } from "../../apps/web/app/r07/live/activity.ts";

try {
  const signatures = process.argv.slice(2);
  if (!signatures.length || signatures.length > 20 || new Set(signatures).size !== signatures.length ||
      signatures.some(s => !/^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(s))) throw new Error("Invalid receipt list");
  const rpc = helius("devnet");
  await requireCluster(rpc);
  const rows = Object.create(null);
  for (const signature of signatures) {
    const receipt = await rpc.connection.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    const owner = receipt?.transaction.message.staticAccountKeys[0]?.toBase58();
    if (!owner || receipt.transaction.signatures[0] !== signature || !Number.isSafeInteger(receipt.blockTime) ||
        receipt.blockTime <= 0 || receipt.blockTime * 1000 > Date.now()) throw new Error("Receipt unavailable");
    const trade = await tradeFact(rpc.connection, receipt, owner);
    if (!trade) throw new Error("Unsupported trade receipt");
    (rows[owner] ??= []).push({ signature, confirmedAt: receipt.blockTime * 1000,
      label: trade.kind === "open" ? "Open position" : "Close position", trade });
  }
  const paired = Object.values(rows).reduce((count, activity) => count + closedPositions(activity).length, 0);
  if (paired * 2 !== signatures.length) throw new Error("Unmatched receipt pairs");
  console.error("HISTORY_RECEIPTS_VERIFIED: " + signatures.length + " receipts, " + paired + " closed positions");
  console.log(JSON.stringify(rows));
} catch {
  console.error("HISTORY_SEED_VERIFICATION_BLOCKED");
  process.exitCode = 1;
}
