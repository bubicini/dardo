"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SessionWallet } from "@adaptive-perps/sdk/local-session";

export function SessionRevoke({ market, owner, generation }: { market: string; owner: string; generation: string }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => setReady(true), []);

  async function revoke() {
    const wallet = (window as Window & { solana?: SessionWallet }).solana;
    if (!wallet) {
      setMessage("Open this view with an injected Solana wallet.");
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const { revokeLocalSession } = await import("@adaptive-perps/sdk/local-session");
      await revokeLocalSession(wallet, market, owner, generation);
      setMessage("Revocation confirmed.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Revocation failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" onClick={revoke} disabled={!ready || pending}>
        {pending ? "Confirming revocation…" : "Revoke session"}
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}
