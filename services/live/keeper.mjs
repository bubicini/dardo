import { keeperIndex } from "../../packages/sdk/keeper-index.ts";
import { marketAccounts } from "../../packages/sdk/instructions.ts";
import { pause } from "./runtime.mjs";
import { runKeeper } from "../../packages/sdk/keeper.ts";

export function liveKeeper(client, connection, market, actor, sender) {
  const index = keeperIndex(client, [], market);
  let cursor;
  const book = marketAccounts(market, "live").book;
  return {
    async tick(now) {
      // Bound work on both boot and reconnect. Never advance past unknown history.
      const list = [];
      let before;
      for (let page = 0; page < 4; page++) {
        const rows = await connection.getSignaturesForAddress(book, { limit: 24, until: cursor, before }, "confirmed");
        list.push(...rows);
        if (rows.length < 24) break;
        const next = rows.at(-1)?.signature;
        if (!next || next === before || page === 3) throw new Error("Keeper history window exceeded");
        before = next;
      }
      const confirmed = [];
      for (const row of [...list].reverse()) {
        if (row.err) continue;
        await pause(150);
        const tx = await connection.getTransaction(row.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
        if (!tx?.meta?.logMessages) throw new Error("Confirmed transaction logs unavailable");
        confirmed.push([row.slot, row.signature, tx.meta.logMessages]);
      }
      for (const entry of confirmed) index.ingest(...entry);
      cursor = list[0]?.signature ?? cursor;
      await index.reconcile(now, candidates => runKeeper({
        client, actor, candidates,
        mode: "live", snapshot: async keys => { await pause(150); return connection.getMultipleAccountsInfo(keys, "confirmed"); },
        preflight: sender.simulate, submit: sender.submit,
      }));
      return index.status();
    },
  };
}
