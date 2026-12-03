import type { Connection, Transaction } from "@solana/web3.js";

export interface PhantomWallet {
  readonly isPhantom: boolean;
  readonly publicKey: { toBase58(): string } | null;
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect(): Promise<void>;
  signTransaction(transaction: Transaction): Promise<Transaction>;
  on(event: "accountChanged" | "disconnect", listener: () => void): void;
  off(event: "accountChanged" | "disconnect", listener: () => void): void;
}

export function phantom() {
  const wallet = (window as Window & { phantom?: { solana?: PhantomWallet } }).phantom?.solana;
  if (!wallet?.isPhantom) throw new Error("Open this page in a browser with Phantom.");
  return wallet;
}

export type Pending = { signature: string; lastValidBlockHeight: number };

function pendingKey(owner: string) {
  return `dardo:devnet:pending:${owner}`;
}

export function pendingFor(owner: string): Pending | null {
  const value = localStorage.getItem(pendingKey(owner));
  if (!value) return null;
  const record = JSON.parse(value) as Pending;
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(record.signature) || !Number.isSafeInteger(record.lastValidBlockHeight)) {
    throw new Error("Stored transaction status is invalid.");
  }
  return record;
}

export function storePending(owner: string, pending: Pending) {
  localStorage.setItem(pendingKey(owner), JSON.stringify(pending));
}

export function clearPending(owner: string, pending: Pending) {
  if (pendingFor(owner)?.signature === pending.signature) localStorage.removeItem(pendingKey(owner));
}

export async function statusOf(connection: Connection, pending: Pending) {
  const status = async () => (await connection.getSignatureStatuses([pending.signature], { searchTransactionHistory: true })).value[0];
  const checked = await status();
  if (checked?.confirmationStatus === "confirmed" || checked?.confirmationStatus === "finalized") {
    return checked.err ? { kind: "failed" as const, slot: checked.slot } : { kind: "confirmed" as const, slot: checked.slot };
  }
  if (!checked && await connection.getBlockHeight("finalized") > pending.lastValidBlockHeight && !(await status())) {
    return { kind: "expired" as const };
  }
  return { kind: "pending" as const };
}
