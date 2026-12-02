import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { dardoInstructions } from "./instructions.ts";

export interface SessionWallet {
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  signTransaction(transaction: Transaction): Promise<Transaction>;
}

export async function revokeLocalSession(wallet: SessionWallet, marketAddress: string, ownerAddress: string, generation: string) {
  if (!["127.0.0.1", "localhost"].includes(window.location.hostname)) {
    throw new Error("Session revocation in this view requires localhost.");
  }
  const connection = new Connection("http://127.0.0.1:3899", "confirmed");
  const owner = new PublicKey(ownerAddress);
  const market = new PublicKey(marketAddress);
  const walletOwner = (await wallet.connect()).publicKey.toBase58();
  if (walletOwner !== ownerAddress) throw new Error("Connect the trader's owner wallet.");

  const block = await connection.getLatestBlockhash("confirmed");
  const instruction = await dardoInstructions({ connection }).revokeSession(market, owner, BigInt(generation));
  const transaction = new Transaction({ feePayer: owner, blockhash: block.blockhash,
    lastValidBlockHeight: block.lastValidBlockHeight }).add(instruction);
  const signed = await wallet.signTransaction(transaction);
  const signature = await connection.sendRawTransaction(signed.serialize());
  for (let attempt = 0; attempt < 25; attempt++) {
    const outcome = (await connection.getSignatureStatuses([signature])).value[0];
    if (outcome?.err) throw new Error("The validator rejected the revocation.");
    if (outcome?.confirmationStatus === "confirmed" || outcome?.confirmationStatus === "finalized") return signature;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("Revocation confirmation timed out. Refresh to check the current generation.");
}
