import { PublicKey, type Connection, type Transaction } from "@solana/web3.js";
import { getWallets } from "@wallet-standard/app";
import type { StandardConnectFeature, StandardDisconnectFeature, StandardEventsFeature } from "@wallet-standard/features";
import type { SolanaSignTransactionFeature } from "@solana/wallet-standard-features";

import { diagnoseBudgetReturn, unsignedWire, verifyWalletWire, WalletSignatureError } from "./reviewed-wire.ts";
export { WalletSignatureError } from "./reviewed-wire.ts";

export const walletNames = ["Phantom", "Solflare"] as const;
export type WalletName = typeof walletNames[number];
type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type Account = Wallet["accounts"][number];
type Features = StandardConnectFeature & Partial<StandardDisconnectFeature> &
  StandardEventsFeature & SolanaSignTransactionFeature;
export type Provider = Wallet & { name: WalletName; features: Features };

export function getProviders() {
  return getWallets().get().filter((wallet): wallet is Provider => {
    if (wallet.name !== "Phantom" && wallet.name !== "Solflare") return false;
    const features = wallet.features as Partial<Features>;
    return typeof features["standard:connect"]?.connect === "function" &&
      typeof features["standard:events"]?.on === "function" &&
      typeof features["solana:signTransaction"]?.signTransaction === "function" &&
      features["solana:signTransaction"].supportedTransactionVersions?.includes("legacy");
  });
}

export type WalletSession = {
  wallet: Provider;
  account: Account;
  owner: string;
};

export type SigningChain = "solana:devnet" | "solana:localnet";

export function selectedAccount(wallet: Provider, chain: SigningChain, accounts = wallet.accounts) {
  const account = accounts[0];
  if (!account || !account.features.includes("solana:signTransaction") ||
      (chain === "solana:devnet" && (!wallet.chains.includes(chain) || !account.chains.includes(chain)))) return null;
  const key = new PublicKey(account.publicKey);
  return key.toBase58() === account.address ? account : null;
}

export function walletError(error: unknown, name: WalletName, fallback: string) {
  if (typeof error === "object" && error !== null && "code" in error && error.code === 4001) {
    return `${name} signature or connection was declined.`;
  }
  if (error instanceof Error && /reject|declin|cancel/i.test(error.message) && !/fetch|https?:|failed to/i.test(error.message)) {
    return `${name} · ${error.message}`;
  }
  return error instanceof Error && !/fetch|https?:|failed to|429/i.test(error.message)
    ? `${name} · ${error.message}` : `${name} · ${fallback}`;
}

export async function signReviewedTransaction(
  session: WalletSession, transaction: Transaction, chain: SigningChain, onRequest?: () => void, diagnosticRpc?: Connection, onWalletReturn?: () => void,
) {
  const approved = transaction.compileMessage();
  // Local inspector transactions stay on loopback. Some extensions do not
  // advertise localnet, so leave the optional signing chain unset for those.
  const signingChain = session.account.chains.includes(chain) ? chain : undefined;
  const request = session.wallet.features["solana:signTransaction"].signTransaction({
    account: session.account,
    chain: signingChain,
    transaction: unsignedWire(transaction).serialize(),
  });
  onRequest?.();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new WalletSignatureError("The wallet signing request timed out. Close the prompt and review again.")), 120_000);
  });
  const outputs = await Promise.race([request, deadline]).finally(() => {
    clearTimeout(timeout);
    onWalletReturn?.();
  });
  if (!Array.isArray(outputs) || outputs.length !== 1) {
    throw new WalletSignatureError("Wallet returned an unexpected number of signed transactions.");
  }
  if (!(outputs[0]?.signedTransaction instanceof Uint8Array)) throw new WalletSignatureError("Wallet returned undecodable transaction bytes.");
  const owner = new PublicKey(session.owner);
  if (diagnosticRpc && chain === "solana:devnet") {
    return diagnoseBudgetReturn(diagnosticRpc, approved, outputs[0].signedTransaction, owner);
  }
  return verifyWalletWire(approved, outputs[0].signedTransaction, owner, chain === "solana:devnet");
}
