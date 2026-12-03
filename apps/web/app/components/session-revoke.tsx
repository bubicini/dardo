"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PreviewDialog } from "../r07/components/layout/preview-dialog";
import { useWalletSession } from "../r07/live/use-wallet-session";
import { walletPicker } from "../r07/live/wallet-picker";
import { signReviewedTransaction, walletError } from "../r07/live/wallet-provider";
import "../r07/r07.css";

export function SessionRevoke({ market, owner, generation }: { market: string; owner: string; generation: string }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const locked = useRef(false);
  const wallet = useWalletSession("solana:localnet", () => setMessage(""));
  const name = wallet.session?.wallet.name;

  async function revoke() {
    const session = wallet.sessionRef.current;
    if (!session || locked.current) return;
    locked.current = true;
    setPending(true);
    setMessage("");
    try {
      const { revokeLocalSession } = await import("@adaptive-perps/sdk/local-session");
      await revokeLocalSession({
        connect: async () => {
          wallet.assertCurrent(session);
          return { publicKey: { toBase58: () => session.owner } };
        },
        signTransaction: async transaction => {
          wallet.assertCurrent(session);
          const { signed } = await signReviewedTransaction(session, transaction, "solana:localnet");
          wallet.assertCurrent(session);
          return signed;
        },
      }, market, owner, generation);
      if (wallet.sessionRef.current === session) setMessage(`Revocation confirmed with ${session.wallet.name}.`);
      router.refresh();
    } catch (error) {
      if (wallet.sessionRef.current === session) setMessage(walletError(error, session.wallet.name, "Revocation failed."));
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" disabled={wallet.switching} onClick={() => setPicking(true)}>
        {name ?? "Connect wallet"}
      </button>{" "}
      <button type="button" onClick={revoke} disabled={!name || pending || wallet.switching}>
        {pending ? `Confirming revocation with ${name ?? "wallet"}…` : "Revoke session"}
      </button>
      {(wallet.error || message) && <p role="status">{wallet.error || message}</p>}
      <div className="r07 wallet-dialog">
        <PreviewDialog content={picking ? walletPicker(wallet, () => setPicking(false), "Localnet") : null}
          onClose={() => setPicking(false)} />
      </div>
    </>
  );
}
