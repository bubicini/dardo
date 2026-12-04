import type { Action } from "./transaction.ts";

const actions = {
  open: "Open position", close: "Close position", initializeMargin: "Initialize margin", depositMargin: "Deposit margin",
  withdrawMargin: "Withdraw margin", depositLp: "Deposit liquidity", withdrawLp: "Withdraw liquidity", revoke: "Revoke session",
} satisfies Record<Action["kind"], string>;

export type Activity = { signature: string; confirmedAt: number; label: string };
const storageKey = (owner: string) => `dardo:devnet:activity:${owner}`;
const limit = 20;
const labels = new Set([...Object.values(actions), "Confirmed transaction"]);

export function readActivity(owner: string): Activity[] {
  try {
    const raw = localStorage.getItem(storageKey(owner));
    if (!raw || raw.length > 6000) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, limit).filter((entry): entry is Activity => entry &&
      typeof entry.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(entry.signature) &&
      Number.isSafeInteger(entry.confirmedAt) && entry.confirmedAt > 0 && entry.confirmedAt <= Date.now() && labels.has(entry.label));
  } catch { return []; }
}

export function rememberActivity(owner: string, signature: string, action: unknown) {
  const label = typeof action === "string" && Object.hasOwn(actions, action) ? actions[action as keyof typeof actions] : "Confirmed transaction";
  const entries = [{ signature, label, confirmedAt: Date.now() }, ...readActivity(owner).filter(row => row.signature !== signature)].slice(0, limit);
  try { localStorage.setItem(storageKey(owner), JSON.stringify(entries)); } catch { /* Keep the receipt in memory. */ }
  return entries;
}
