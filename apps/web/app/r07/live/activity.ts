import { DEFAULT_MINT } from "./devnet.ts";
import type { TradeFact } from "./history-receipt.ts";
import type { Action } from "./transaction.ts";

const actions = {
  open: "Open position", close: "Close position", initializeMargin: "Initialize margin", depositMargin: "Deposit margin",
  withdrawMargin: "Withdraw margin", depositLp: "Deposit liquidity", withdrawLp: "Withdraw liquidity", revoke: "Revoke session",
} satisfies Record<Action["kind"], string>;

export type Activity = { signature: string; confirmedAt: number; label: string; trade?: TradeFact };
const storageKey = (owner: string, mint: string) => `dardo:devnet:activity:${owner}${mint === DEFAULT_MINT ? "" : `:${mint}`}`;
const limit = 20;
const labels = new Set([...Object.values(actions), "Confirmed transaction"]);

export function readActivity(owner: string, mint = DEFAULT_MINT): Activity[] {
  try {
    const raw = localStorage.getItem(storageKey(owner, mint));
    if (!raw || raw.length > 24000) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, limit).filter((entry): entry is Activity => entry &&
      typeof entry.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(entry.signature) &&
      Number.isSafeInteger(entry.confirmedAt) && entry.confirmedAt > 0 && entry.confirmedAt <= Date.now() && labels.has(entry.label))
      .map(entry => ({ ...entry, trade: validFact(entry.trade) ? entry.trade : undefined }));
  } catch { return []; }
}

const uint = (v: unknown): v is string => typeof v === "string" && /^\d{1,20}$/.test(v);
export function validFact(value: unknown): value is TradeFact {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return uint(v.nonce) && typeof v.slot === "number" && Number.isSafeInteger(v.slot) && v.slot >= 0 &&
    (v.kind === "open" ? (v.side === "long" || v.side === "short") && uint(v.margin) && BigInt(v.margin) > 0n &&
      typeof v.leverage === "number" && Number.isInteger(v.leverage) && v.leverage >= 1 && v.leverage <= 100 && uint(v.openFee) :
      v.kind === "close" && typeof v.pnl === "string" && /^-?\d{1,20}$/.test(v.pnl) && uint(v.closeFee) && uint(v.minPayout));
}

export function mergeActivity(owner: string, incoming: Activity[], mint = DEFAULT_MINT) {
  const rows = new Map(readActivity(owner, mint).map(row => [row.signature, row]));
  for (const row of incoming) {
    const previous = rows.get(row.signature);
    rows.set(row.signature, { ...previous, ...row, trade: row.trade ?? previous?.trade });
  }
  const entries = [...rows.values()].sort((a, b) => b.confirmedAt - a.confirmedAt).slice(0, limit);
  try { localStorage.setItem(storageKey(owner, mint), JSON.stringify(entries)); } catch { /* Keep in memory. */ }
  return entries;
}

export function rememberActivity(owner: string, signature: string, action: unknown, trade?: TradeFact, mint = DEFAULT_MINT) {
  const label = typeof action === "string" && Object.hasOwn(actions, action) ? actions[action as keyof typeof actions] : "Confirmed transaction";
  return mergeActivity(owner, [{ signature, label, confirmedAt: Date.now(), trade }], mint);
}


// PnL after both protocol fees; network fees and refundable account rent are separate.
export function closedPositions(entries: Activity[]) {
  const opens = new Map<string, Activity & { trade: Extract<TradeFact, {kind: "open"}> }>();
  const closed = [];
  const ordered = entries.filter(row => validFact(row.trade)).sort((a,b) => a.trade!.slot - b.trade!.slot || (a.trade!.kind === b.trade!.kind ? 0 : a.trade!.kind === "open" ? -1 : 1));
  for (const row of ordered) {
    const trade = row.trade!;
    if (trade.kind === "open") {
      opens.set(trade.nonce, { ...row, trade });
    } else {
      const open = opens.get(trade.nonce);
      if (!open || open.trade.slot > trade.slot) continue;
      const margin = BigInt(open.trade.margin), pnl = BigInt(trade.pnl);
      const payout = margin + pnl - BigInt(trade.closeFee);
      if (payout < BigInt(trade.minPayout) || payout < 0n) continue;
      const net = pnl - BigInt(open.trade.openFee) - BigInt(trade.closeFee);
      closed.push({ open, close: row, side: open.trade.side, leverage: open.trade.leverage, margin,
        size: margin * BigInt(open.trade.leverage), pnl: net, roiUnits: net * 1_000_000n / margin });
      opens.delete(trade.nonce);
    }
  }
  return closed.reverse();
}
