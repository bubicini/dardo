"use client";

import { useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { encodeSignature } from "@adaptive-perps/sdk/instructions";
import { sol } from "./admission";
import { devnetConnection, verifyDevnet } from "./devnet";
import { terminalProtocol } from "./protocol";
import type { TerminalState } from "./state";
import { simulate, type Action, type Plan } from "./transaction";
import { clearPending, pendingFor, phantom, statusOf, storePending, type PhantomWallet } from "./wallet";
import { decodeTerminal } from "./wire";

const rpc = devnetConnection();
const errorMessage = (error: unknown, fallback: string) =>
  typeof error === "object" && error !== null && "code" in error && error.code === 4001
    ? "Phantom signature or connection was declined."
    : error instanceof Error && !/fetch|https?:|failed to|429/i.test(error.message)
      ? error.message : fallback;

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
  epoch: number;
};

export function useTerminal() {
  const [owner, setOwner] = useState<string | null>(null);
  const [provider, setProvider] = useState<PhantomWallet | null>(null);
  const [state, setState] = useState<TerminalState | null>(null);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState("");
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const wallet = useRef<PhantomWallet | null>(null);
  const ownerRef = useRef<string | null>(null);
  const epoch = useRef(0);
  const locked = useRef(false);
  const revision = useRef(0);

  function invalidate(next: string | null) {
    if (ownerRef.current === next) return;
    epoch.current++;
    ownerRef.current = next;
    revision.current = 0;
    setOwner(next);
    setState(null);
    setReview(null);
    setReceipt(null);
    setPending(false);
    setMessage("");
    setReadError("");
    setReading(true);
  }

  useEffect(() => {
    if (!provider) return;
    const connected = provider;
    function change() {
      if (wallet.current !== connected) return;
      invalidate(connected.publicKey?.toBase58() ?? null);
    }
    function disconnect() {
      if (wallet.current !== connected) return;
      wallet.current = null;
      setProvider(null);
      invalidate(null);
    }
    provider.on("accountChanged", change);
    provider.on("disconnect", disconnect);
    return () => {
      provider.off("accountChanged", change);
      provider.off("disconnect", disconnect);
    };
  }, [provider]);

  useEffect(() => {
    const controller = new AbortController();
    const generation = epoch.current;
    const current = () => !controller.signal.aborted && generation === epoch.current;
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
              setMessage(outcome.kind === "confirmed" ? "Confirmed on Devnet." :
                outcome.kind === "failed" ? "Devnet rejected the transaction. Account state refreshed." :
                  "Blockhash expired. Account state refreshed. Review a new transaction to retry.");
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
  }, [owner]);

  function checkOwner(expected: string, generation: number) {
    const provider = wallet.current;
    if (!provider || epoch.current !== generation || provider.publicKey?.toBase58() !== expected) {
      throw new Error("The Phantom account changed. Review a new transaction.");
    }
    return provider;
  }

  async function connect() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      if (wallet.current && ownerRef.current) {
        const previous = wallet.current;
        wallet.current = null;
        setProvider(null);
        invalidate(null);
        await previous.disconnect();
      } else {
        const provider = phantom();
        await verifyDevnet(rpc);
        const identity = new PublicKey((await provider.connect()).publicKey.toBase58()).toBase58();
        if (provider.publicKey?.toBase58() !== identity) throw new Error("The Phantom account changed.");
        wallet.current = provider;
        setProvider(provider);
        invalidate(identity);
      }
    } catch (error) {
      setMessage(errorMessage(error, "Phantom could not connect to Devnet."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function startReview(action: Action) {
    const address = ownerRef.current;
    if (!address || locked.current) return;
    const generation = epoch.current;
    locked.current = true;
    setBusy(true);
    setMessage("");
    setReceipt(null);
    try {
      if (pendingFor(address)) throw new Error("Wait for the previous transaction to reconcile.");
      const fresh = await terminalProtocol.read(rpc, new PublicKey(address), revision.current);
      const plan = await terminalProtocol.review(rpc, fresh, action);
      const { fee, rent } = await terminalProtocol.prepare(rpc, plan, fresh);
      checkOwner(address, generation);
      setReview({ plan, fee, rent, epoch: generation });
    } catch (error) {
      if (epoch.current === generation) setMessage(errorMessage(error, "Could not prepare a Devnet transaction."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function confirm(review: Review) {
    const { plan, epoch: generation } = review;
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setReview(null);
    setMessage("");
    try {
      const provider = checkOwner(plan.owner, generation);
      await navigator.locks.request(`dardo:devnet:${plan.owner}`, { ifAvailable: true }, async lock => {
        if (!lock || pendingFor(plan.owner)) throw new Error("Wait for the previous transaction to reconcile.");
        const fresh = await terminalProtocol.read(rpc, new PublicKey(plan.owner), revision.current);
        const prepared = await terminalProtocol.prepare(rpc, plan, fresh);
        if (prepared.fee !== review.fee || prepared.rent !== review.rent) throw new Error("Network costs changed. Review again.");
        await simulate(rpc, prepared.transaction);
        checkOwner(plan.owner, generation);
        const message = prepared.transaction.serializeMessage();
        const signed = await provider.signTransaction(prepared.transaction);
        checkOwner(plan.owner, generation);
        if (!message.equals(signed.serializeMessage()) || !signed.signature || !signed.verifySignatures()) {
          throw new Error("Phantom returned a different or invalid transaction.");
        }
        const wire = signed.serialize();
        const signature = encodeSignature(signed.signature);
        const height = await rpc.getBlockHeight("confirmed");
        if (height > prepared.lastValidBlockHeight) throw new Error("Blockhash expired. Review again.");
        if ((plan.action.kind === "open" || plan.action.kind === "close") &&
            BigInt(await rpc.getSlot("confirmed")) > plan.slot) throw new Error("The quote expired. Review it again.");
        // Simulate the same reviewed bytes again after wallet latency, before any broadcast.
        await simulate(rpc, signed);
        checkOwner(plan.owner, generation);
        storePending(plan.owner, { signature, lastValidBlockHeight: prepared.lastValidBlockHeight });
        setPending(true);
        setMessage("Confirming Devnet transaction…");
        try {
          const submitted = await rpc.sendRawTransaction(wire, { maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: fresh.context });
          if (submitted !== signature) throw new Error("Unexpected RPC signature.");
        } catch {
          if (epoch.current === generation) setMessage("Submission status is uncertain. Checking the signature before any retry.");
        }
      });
    } catch (error) {
      if (epoch.current === generation) setMessage(errorMessage(error, "Devnet transaction could not be prepared or signed."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const reviewDialog = review && {
    title: review.plan.title,
    description: "Review this Solana Devnet transaction. Phantom will ask you to sign it.",
    rows: [...review.plan.rows, ["Network fee", sol(review.fee)], ["Account rent", sol(review.rent)]] as [string, string][],
    onConfirm: () => void confirm(review),
  };

  return { owner, state, busy, pending, reading, readError, message, receipt, connect, startReview, reviewDialog,
    closeReview: () => setReview(null) };
}
