"use client";

import { useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { encodeSignature } from "@adaptive-perps/sdk/instructions";
import { sol } from "./admission";
import { devnetConnection, verifyDevnet } from "./devnet";
import { terminalProtocol } from "./protocol";
import type { TerminalState } from "./state";
import { simulate, type Action, type Plan } from "./transaction";
import { clearPending, pendingFor, statusOf, storePending } from "./wallet";
import { decodeTerminal } from "./wire";
import { useWalletSession } from "./use-wallet-session";
import { signReviewedTransaction, walletError, type WalletSession } from "./wallet-provider";

const rpc = devnetConnection();
async function publicState(owner: string | null, signal: AbortSignal) {
  const response = await fetch(owner ? `/api/terminal?owner=${encodeURIComponent(owner)}` : "/api/terminal", {
    cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  });
  if (!response.ok) throw new Error("Verified Devnet data is unavailable.");
  const result = decodeTerminal(await response.text());
  if (result.owner !== owner) throw new Error("The wallet snapshot changed.");
  return result;
}

type Review = {
  plan: Plan;
  fee: bigint;
  rent: bigint;
  session: WalletSession;
};

export function useTerminal() {
  const [state, setState] = useState<TerminalState | null>(null);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState("");
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const revision = useRef(0);

  const wallet = useWalletSession("solana:devnet", () => {
    revision.current = 0;
    setState(null);
    setReview(null);
    setReceipt(null);
    setPending(false);
    setMessage("");
    setReadError("");
    setReading(true);
  }, () => verifyDevnet(rpc));
  const owner = wallet.session?.owner ?? null;

  useEffect(() => {
    const controller = new AbortController();
    const generation = wallet.epoch.current;
    const current = () => !controller.signal.aborted && generation === wallet.epoch.current;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (owner) {
          const record = pendingFor(owner);
          if (record) {
            setPending(true);
            const outcome = await statusOf(rpc, record);
            if (!current()) return;
            if (outcome.kind !== "pending") {
              const fresh = await terminalProtocol.read(rpc, new PublicKey(owner), "slot" in outcome ? outcome.slot : undefined);
              if (!current()) return;
              revision.current = fresh.context;
              setState(fresh);
              clearPending(owner, record);
              setPending(false);
              setReceipt(outcome.kind === "confirmed" ? record.signature : null);
              const status = outcome.kind === "confirmed" ? "Confirmed on Devnet." :
                outcome.kind === "failed" ? "Devnet rejected the transaction. Account state refreshed." :
                  "Blockhash expired. Account state refreshed. Review a new transaction to retry.";
              setMessage(record.signedWith ? `${status} Signed with ${record.signedWith}.` : status);
            }
          } else {
            setPending(false);
          }
        }
        const fresh = await publicState(owner, controller.signal);
        if (!current()) return;
        if (fresh.context >= revision.current) {
          revision.current = fresh.context;
          setState(fresh);
          setReadError("");
        }
      } catch {
        if (!current()) return;
        setState(null);
        setReadError("Verified Devnet data is unavailable.");
      } finally {
        if (current()) {
          setReading(false);
          timer = setTimeout(poll, 4000);
        }
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [owner, wallet.version]);

  async function startReview(action: Action) {
    const session = wallet.sessionRef.current;
    if (!session || locked.current) return;
    const address = session.owner;
    locked.current = true;
    setBusy(true);
    setMessage("");
    setReceipt(null);
    try {
      if (pendingFor(address)) throw new Error("Wait for the previous transaction to reconcile.");
      const fresh = await terminalProtocol.read(rpc, new PublicKey(address), revision.current);
      const plan = await terminalProtocol.review(rpc, fresh, action);
      const { fee, rent } = await terminalProtocol.prepare(rpc, plan, fresh);
      wallet.assertCurrent(session);
      setReview({ plan, fee, rent, session });
    } catch (error) {
      if (wallet.sessionRef.current === session) setMessage(walletError(error, session.wallet.name, "Could not prepare a Devnet transaction."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function confirm(review: Review) {
    const { plan, session } = review;
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setReview(null);
    setMessage("");
    try {
      wallet.assertCurrent(session);
      await navigator.locks.request(`dardo:devnet:${plan.owner}`, { ifAvailable: true }, async lock => {
        if (!lock || pendingFor(plan.owner)) throw new Error("Wait for the previous transaction to reconcile.");
        const fresh = await terminalProtocol.read(rpc, new PublicKey(plan.owner), revision.current);
        const prepared = await terminalProtocol.prepare(rpc, plan, fresh);
        if (prepared.fee !== review.fee || prepared.rent !== review.rent) throw new Error("Network costs changed. Review again.");
        await simulate(rpc, prepared.transaction);
        wallet.assertCurrent(session);
        const { signed, signature } = await signReviewedTransaction(session, prepared.transaction, "solana:devnet");
        wallet.assertCurrent(session);
        const wire = signed.serialize();
        const transactionId = encodeSignature(signature);
        const height = await rpc.getBlockHeight("confirmed");
        if (height > prepared.lastValidBlockHeight) throw new Error("Blockhash expired. Review again.");
        if ((plan.action.kind === "open" || plan.action.kind === "close") &&
            BigInt(await rpc.getSlot("confirmed")) > plan.slot) throw new Error("The quote expired. Review it again.");
        // Simulate the same reviewed bytes again after wallet latency, before any broadcast.
        await simulate(rpc, signed);
        wallet.assertCurrent(session);
        storePending(plan.owner, { signature: transactionId, lastValidBlockHeight: prepared.lastValidBlockHeight, signedWith: session.wallet.name });
        setPending(true);
        setMessage(`Confirming Devnet transaction signed with ${session.wallet.name}…`);
        try {
          const submitted = await rpc.sendRawTransaction(wire, { maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: fresh.context });
          if (submitted !== transactionId) throw new Error("Unexpected RPC signature.");
        } catch {
          if (wallet.sessionRef.current === session) {
            setMessage(`Submission status is uncertain. Checking the ${session.wallet.name} signature before any retry.`);
          }
        }
      });
    } catch (error) {
      if (wallet.sessionRef.current === session) setMessage(walletError(error, session.wallet.name, "Devnet transaction could not be prepared or signed."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const reviewDialog = review && {
    title: review.plan.title,
    description: `Review this Solana Devnet transaction. ${review.session.wallet.name} will ask you to sign it.`,
    confirmLabel: `Sign with ${review.session.wallet.name}`,
    rows: [...review.plan.rows, ["Network fee", sol(review.fee)], ["Account rent", sol(review.rent)]] as [string, string][],
    onConfirm: () => void confirm(review),
  };

  return { owner, state, busy, pending, reading, readError, message, receipt, wallet, startReview, reviewDialog,
    closeReview: () => setReview(null) };
}
