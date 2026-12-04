"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { dardoInstructions, encodeSignature } from "@adaptive-perps/sdk/instructions";
import { PreviewDialog } from "../r07/components/layout/preview-dialog";
import { useWalletSession } from "../r07/live/use-wallet-session";
import { walletPicker } from "../r07/live/wallet-picker";
import { signReviewedTransaction, WalletSignatureError } from "../r07/live/wallet-provider";
import { clearPending, pendingFor, statusOf, storePending } from "../r07/live/wallet";
import { assertReviewCurrent, assertWalletFunds, reviewWindow, simulate } from "../r07/live/transaction";
import { computeLimit, messageFee, ReviewError, unsignedWire, withReviewedBudget } from "../r07/live/reviewed-wire";
import { sol } from "../r07/live/admission";
import "../r07/r07.css";

const rpc = new Connection("http://127.0.0.1:3899", "confirmed");
const scope = "localnet";
const action = { kind: "revoke" } as const;

async function verifyLoopback() {
  if (!["localhost", "127.0.0.1"].includes(window.location.hostname)) {
    throw new ReviewError("Session revocation in this view requires localhost.");
  }
  const genesis = await rpc.getGenesisHash();
  if ([
    "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
    "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
  ].includes(genesis)) throw new ReviewError("The inspector requires a local fixture validator.");
}

export function SessionRevoke({ market, owner, generation }: { market: string; owner: string; generation: string }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [review, setReview] = useState<{ fee: bigint; deadline: bigint } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const locked = useRef(false);
  const wallet = useWalletSession("solana:localnet", () => {
    setReview(null);
    setMessage("");
    setPending(false);
  }, verifyLoopback);
  const name = wallet.session?.wallet.name;

  useEffect(() => {
    const session = wallet.sessionRef.current;
    if (!session || session.owner !== owner) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const current = () => !disposed && wallet.sessionRef.current === session;
    async function poll() {
      try {
        const record = pendingFor(owner, scope);
        if (!record) return;
        setPending(true);
        await verifyLoopback();
        const outcome = await statusOf(rpc, record);
        if (!current() || outcome.kind === "pending") return;
        const { readLocalBalances } = await import("@adaptive-perps/sdk/local-balances");
        const state = await readLocalBalances(market, owner);
        if (!current() || (outcome.slot !== undefined && state.slot < outcome.slot)) return;
        clearPending(owner, record, scope);
        setPending(false);
        setMessage(outcome.kind === "confirmed" ? `Revocation confirmed with ${record.signedWith ?? session!.wallet.name}.` :
          "Revocation did not confirm. The session is refreshed. Review again before retrying.");
        router.refresh();
      } catch {
        if (current()) setMessage("Could not reconcile the local signature. Check the local validator before retrying.");
      } finally {
        if (current()) timer = setTimeout(poll, 1000);
      }
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [wallet.version, market, owner, router]);

  async function revoke() {
    const session = wallet.sessionRef.current;
    if (!session || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (session.owner !== owner) throw new ReviewError("Connect the trader's owner wallet.");
      if (!navigator.locks?.request) throw new ReviewError("Browser transaction locking is unavailable.");
      await navigator.locks.request(`dardo:${scope}:${owner}`, { ifAvailable: true }, async lock => {
        if (!lock || pendingFor(owner, scope)) throw new ReviewError("Wait for the previous local transaction to reconcile.");
        await verifyLoopback();
        const { readLocalBalances } = await import("@adaptive-perps/sdk/local-balances");
        async function currentGrant() {
          const state = await readLocalBalances(market, owner);
          if (!state.grant?.active || state.grant.generation !== BigInt(generation)) {
            throw new ReviewError("The session grant changed. Refresh and review again.");
          }
          if (review) assertReviewCurrent(action, review.deadline, BigInt(state.slot));
          return state.slot;
        }
        const slot = await currentGrant();
        const payer = new PublicKey(owner);
        const block = await rpc.getLatestBlockhash("confirmed");
        const instruction = await dardoInstructions({ connection: rpc }).revokeSession(new PublicKey(market), payer, BigInt(generation));
        const transaction = withReviewedBudget(new Transaction({ ...block, feePayer: payer }).add(instruction));
        const fee = await messageFee(rpc, transaction.compileMessage());
        assertWalletFunds(BigInt(await rpc.getBalance(payer, "confirmed")), 0n, 0n, fee);
        wallet.assertCurrent(session);
        if (!review) {
          setReview({ fee, deadline: BigInt(slot) + reviewWindow(action) });
          return;
        }
        if (fee !== review.fee) throw new ReviewError("Local network fee changed. Review again.");
        await simulate(rpc, unsignedWire(transaction), false);
        assertReviewCurrent(action, review.deadline, BigInt(await rpc.getSlot("confirmed")));
        wallet.assertCurrent(session);
        const packet = await signReviewedTransaction(session, transaction, "solana:localnet", () => {
          setReview(null);
          setMessage(`Waiting for ${session.wallet.name}…`);
        });
        wallet.assertCurrent(session);
        await simulate(rpc, packet.transaction, true);
        await verifyLoopback();
        await currentGrant();
        const finalFee = await messageFee(rpc, packet.message);
        if (finalFee !== fee) throw new ReviewError("Final local network fee changed. Review again.");
        assertWalletFunds(BigInt(await rpc.getBalance(payer, "confirmed")), 0n, 0n, finalFee);
        if (await rpc.getBlockHeight("confirmed") > block.lastValidBlockHeight) throw new ReviewError("Blockhash expired. Review again.");
        assertReviewCurrent(action, review.deadline, BigInt(await rpc.getSlot("confirmed")));
        wallet.assertCurrent(session);
        if (pendingFor(owner, scope)) throw new ReviewError("Wait for the previous local transaction to reconcile.");
        const signature = encodeSignature(packet.signature);
        storePending(owner, { signature, lastValidBlockHeight: block.lastValidBlockHeight, signedWith: session.wallet.name }, scope);
        setPending(true);
        setMessage(`Confirming revocation with ${session.wallet.name}…`);
        try {
          const sent = await rpc.sendRawTransaction(packet.wire, { maxRetries: 0, preflightCommitment: "confirmed" });
          if (sent !== signature) throw new Error("Unexpected local signature.");
        } catch {
          if (wallet.sessionRef.current === session && pendingFor(owner, scope)) {
            setMessage("Local submission is uncertain. Checking the signature before any retry.");
          }
        }
      });
    } catch (error) {
      if (wallet.sessionRef.current === session) {
        setReview(null);
        setMessage(error instanceof ReviewError || error instanceof WalletSignatureError
          ? `${session.wallet.name} · ${error.message}`
          : `${session.wallet.name} · Local revocation could not be completed. Check the wallet and validator before reviewing again.`);
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const dialog = picking ? walletPicker(wallet, () => setPicking(false), "Localnet") :
    review && {
      title: "Revoke session",
      description: "Review the local owner-signed revocation.",
      rows: [
        ["Generation", generation], ["Review expires at slot", String(review.deadline)],
        ["Compute limit", `${computeLimit.toLocaleString("en-US")} CU`], ["Priority fee", "0 SOL"], ["Network fee", sol(review.fee)],
      ] as const,
      confirmLabel: `Sign with ${name}`, busy, confirmDisabled: busy, onConfirm: () => void revoke(),
    };
  return (
    <>
      <button type="button" aria-haspopup="dialog" disabled={wallet.switching} onClick={() => setPicking(true)}>
        {name ?? "Connect wallet"}
      </button>{" "}
      <button type="button" onClick={revoke} disabled={!name || busy || pending || wallet.switching}>
        {pending ? `Confirming revocation with ${name ?? "wallet"}…` : "Revoke session"}
      </button>
      {(wallet.error || message) && <p role="status">{wallet.error || message}</p>}
      <div className="r07 wallet-dialog">
        <PreviewDialog content={dialog}
          onClose={() => { setPicking(false); if (!locked.current) setReview(null); }} />
      </div>
    </>
  );
}
