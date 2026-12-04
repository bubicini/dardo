import type { Connection } from "@solana/web3.js";
import type { WalletName } from "./wallet-provider.ts";

export type Pending = { mint?: string; signature: string; lastValidBlockHeight: number; signedWith?: WalletName; feeLamports?: number; action?: string };

type PendingScope = "devnet" | "localnet";

function pendingKey(owner: string, scope: PendingScope) {
  return `dardo:${scope}:pending:${owner}`;
}

export function pendingFor(owner: string, scope: PendingScope = "devnet"): Pending | null {
  const value = localStorage.getItem(pendingKey(owner, scope));
  if (!value) return null;
  const record = JSON.parse(value) as Pending;
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(record.signature) || !Number.isSafeInteger(record.lastValidBlockHeight) ||
      (record.mint !== undefined && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(record.mint))) {
    throw new Error("Stored transaction status is invalid.");
  }
  if (record.signedWith !== "Phantom" && record.signedWith !== "Solflare") delete record.signedWith;
  return record;
}

export function storePending(owner: string, pending: Pending, scope: PendingScope = "devnet") {
  localStorage.setItem(pendingKey(owner, scope), JSON.stringify(pending));
}

export function clearPending(owner: string, pending: Pending, scope: PendingScope = "devnet") {
  if (pendingFor(owner, scope)?.signature === pending.signature) localStorage.removeItem(pendingKey(owner, scope));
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


// Confirmation and balance reconciliation can complete even when transaction history is unavailable.
export async function confirmedReceipt(connection: Connection, pending: Pending, owner: string, slot: number) {
  if (pending.feeLamports === undefined) return null;
  try {
    const receipt = await connection.getTransaction(pending.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const meta = receipt?.meta;
    if (!receipt || receipt.slot !== slot || !meta || meta.err !== null ||
        receipt.transaction.signatures[0] !== pending.signature ||
        receipt.transaction.message.staticAccountKeys[0]?.toBase58() !== owner ||
        !Number.isSafeInteger(meta.fee) || meta.fee <= 0 || meta.fee !== pending.feeLamports) return null;
    return receipt;
  } catch {
    return null;
  }
}

export async function confirmedNetworkFee(connection: Connection, pending: Pending, owner: string, slot: number) {
  const receipt = await confirmedReceipt(connection, pending, owner, slot);
  return receipt?.meta ? BigInt(receipt.meta.fee) : null;
}
