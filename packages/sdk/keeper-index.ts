import { dardoEvents, traderAccounts, type dardoInstructions } from "./instructions.ts";
import type { PublicKey } from "@solana/web3.js";
import type { Candidate, runKeeper } from "./keeper.ts";

type Outcome = Awaited<ReturnType<typeof runKeeper>>[number];
type Request = { candidate: Candidate; retryAfter: number; failures: number };
type Cursor = { slot: number; signatures: Set<string> };
const BATCH = 64;
const CAPACITY = 256;

/** Event-fed reconciliation queue. A caller seeds the last reconciled positions at startup. */
export function keeperIndex(
  client: ReturnType<typeof dardoInstructions>,
  initial: readonly Candidate[],
  market?: PublicKey,
) {
  const queue = new Map<string, Request>();
  const cursor: Cursor = { slot: 0, signatures: new Set() };
  let lastPass: number | null = null;
  let confirmed = 0;
  let failures = 0;
  let running = false;
  const keyOf = ({ market, owner, nonce }: Candidate) => traderAccounts(market, owner, nonce).position.toBase58();

  function enqueue(candidate: Candidate) {
    if (market && !candidate.market.equals(market)) return;
    const key = keyOf(candidate);
    if (queue.has(key)) return;
    if (queue.size >= CAPACITY) throw new RangeError("Keeper index capacity reached; reconcile or shard positions");
    queue.set(key, { candidate, retryAfter: 0, failures: 0 });
  }
  initial.forEach(enqueue);

  function ingest(slot: number, signature: string, logs: string[]) {
    if (slot < cursor.slot) throw new Error("Out-of-order keeper cursor; reconcile before resuming");
    if (slot > cursor.slot) {
      cursor.slot = slot;
      cursor.signatures.clear();
    }
    if (cursor.signatures.has(signature)) return;
    if (cursor.signatures.size >= CAPACITY) throw new RangeError("Keeper cursor capacity reached");
    for (const { name, data } of dardoEvents(logs, client)) {
      if (name !== "tradeOpened" && name !== "tradeSettled") continue;
      const candidate = { market: data.market, owner: data.owner, nonce: BigInt(`0x${data.nonce.toString(16)}`) };
      if (name === "tradeOpened") enqueue(candidate);
      else queue.delete(keyOf(candidate));
    }
    cursor.signatures.add(signature);
  }

  async function reconcile(now: number, run: (candidates: readonly Candidate[]) => Promise<readonly Outcome[]>) {
    if (running) throw new Error("Keeper pass already running");
    running = true;
    try {
      const due = [...queue].filter(([, request]) => request.retryAfter <= now).slice(0, BATCH);
      if (due.length === 0) return;
      const outcomes = await run(due.map(([, request]) => request.candidate));
      if (outcomes.length !== due.length) throw new Error("Keeper response count does not match the batch");
      for (const [[key, request], outcome] of due.map((entry, i) => [entry, outcomes[i]] as const)) {
        if (queue.get(key) !== request) continue;
        queue.delete(key);
        if (outcome === "missing" || outcome === "submitted") {
          if (outcome === "submitted") confirmed++;
          continue;
        }
        const failed = outcome !== "stale" && outcome !== "no-knockout";
        if (failed) failures++;
        request.failures = failed ? Math.min(request.failures + 1, 5) : 0;
        request.retryAfter = now + 5_000 * 2 ** request.failures;
        queue.set(key, request);
      }
      lastPass = now;
    } finally {
      running = false;
    }
  }

  return {
    ingest,
    reconcile,
    status: () => ({ pending: queue.size, lastPass, confirmed, failures }),
  };
}
