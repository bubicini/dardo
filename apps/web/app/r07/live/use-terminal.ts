"use client";

import { useEffect, useRef, useState } from "react";
import { encodeSignature } from "@adaptive-perps/sdk/instructions";
import { sol } from "./admission";
import { terminalConnection, verifyDevnet } from "./devnet";
import { verifyLighthouseDeployment } from "./lighthouse";
import { terminalProtocol } from "./protocol";
import type { TerminalState } from "./state";
import { accountRents, assertReviewCurrent, assertTradeConsent, assertWalletFunds, refreshTradePlan, recheckPlan, ReviewError, simulate, type Action, type Plan } from "./transaction";
import { clearPending, confirmedNetworkFee, pendingFor, statusOf, storePending } from "./wallet";
import { computeLimit, unsignedWire, verifiedDevnetFee } from "./reviewed-wire";
import { decodeTerminal } from "./wire";
import { rpcMetrics } from "./rpc-metrics";
import { useWalletSession } from "./use-wallet-session";
import { signReviewedTransaction, WalletSignatureError, type WalletName, type WalletSession } from "./wallet-provider";

const rpc = terminalConnection();
const budgetDiagnostic = () => new URLSearchParams(window.location.search).get("wallet-budget-diagnostic") === "1";
const measure = rpcMetrics(() => new URLSearchParams(window.location.search).get("rpc-metrics") === "1", "terminal-phases");
async function phase<T>(name: string, operation: () => Promise<T>) {
  const started = performance.now();
  try {
    const result = await operation();
    measure(name, started);
    return result;
  } catch (error) {
    measure(name, started, error instanceof ReviewError || error instanceof WalletSignatureError ? "verification" : "unavailable");
    throw error;
  }
}

async function readState(owner: string | null, minContextSlot: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ minContextSlot: String(minContextSlot) });
  if (owner) params.set("owner", owner);
  const deadline = AbortSignal.timeout(17_000);
  const response = await fetch(`/api/terminal?${params}`, {
    cache: "no-store", signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (!response.ok) throw new Error("Verified Devnet data is unavailable.");
  const result = decodeTerminal(await response.text());
  if (result.owner !== owner || result.context < minContextSlot) throw new Error("The wallet snapshot changed.");
  return result;
}

type Review = {
  plan: Plan;
  fee: bigint;
  rent: bigint;
  rents: bigint[];
  maxFee: bigint;
  maxDebit: bigint;
  session: WalletSession;
  diagnostic: boolean;
  context: number;
  reviewedAt: number;
};

type Feedback = {
  text: string;
  tone: "working" | "error" | "success";
  retry?: Action;
};

const stageErrors = {
  lock: "Could not acquire the transaction lock. Close any other review for this wallet and try again.",
  account: "Could not read the current owner account. Check the Devnet connection and review again.",
  review: "Could not verify the current terms or network costs. Review the transaction again.",
  unsigned: "Could not complete the pre-sign simulation. Check the Devnet connection and review again.",
  wallet: "Could not complete the signing request. Unlock the extension and review again.",
  signed: "Could not verify the signed transaction on Devnet. Review again.",
  broadcast: "Could not safely start submission. Check the pending transaction status before reviewing again.",
} as const;

function reviewFailure(error: unknown, name: WalletName, stage: keyof typeof stageErrors) {
  if (error instanceof ReviewError || error instanceof WalletSignatureError) return `${name} · ${error.message}`;
  if (stage === "wallet" && ((typeof error === "object" && error !== null && "code" in error && error.code === 4001) ||
      (error instanceof Error && /reject|declin|cancel/i.test(error.message)))) {
    return `${name} declined the signature. Review again when ready.`;
  }
  return `${name} · ${stageErrors[stage]}`;
}

export function useTerminal() {
  const [state, setState] = useState<TerminalState | null>(null);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const revision = useRef(0);
  const wakePoll = useRef<() => void>(() => {});
  const submittedAt = useRef<{ owner: string; signed: number; confirmation: number; confirmed?: boolean } | null>(null);

  const wallet = useWalletSession("solana:devnet", () => {
    revision.current = 0;
    setState(null);
    setReview(null);
    setReceipt(null);
    setPending(false);
    setFeedback(null);
    setReadError("");
    setReading(true);
  }, () => verifyDevnet(rpc));
  const owner = wallet.session?.owner ?? null;

  useEffect(() => {
    const controller = new AbortController();
    const generation = wallet.epoch.current;
    const current = () => !controller.signal.aborted && generation === wallet.epoch.current;
    let timer: ReturnType<typeof setTimeout>;
    let running = false, queued = false, pendingPolls = 0;
    function wake() {
      if (!current()) return;
      clearTimeout(timer);
      if (running) { queued = true; return; }
      void poll();
    }
    async function poll() {
      running = true;
      let waiting = false;
      try {
        const record = owner ? pendingFor(owner) : null;
        if (owner && record) {
          waiting = true;
          pendingPolls++;

          setPending(true);
          try {
            const outcome = await statusOf(rpc, record);
            if (!current()) return;
            if (outcome.kind !== "pending") {
              const timing = submittedAt.current?.owner === owner ? submittedAt.current : null;
              if (timing && outcome.kind === "confirmed" && !timing.confirmed) {
                measure("confirmation", timing.confirmation);
                timing.confirmed = true;
              }
              setFeedback({ text: "Reconciling the transaction with confirmed account balances…", tone: "working" });
              const [fresh, paidFee] = await phase("reconciliation", () => Promise.all([
                readState(owner, Math.max(revision.current, outcome.slot ?? 0), controller.signal),
                outcome.kind === "confirmed" ? confirmedNetworkFee(rpc, record, owner, outcome.slot) : null,
              ]));
              if (!current()) return;
              waiting = false;
              pendingPolls = 0;
              if (timing) {
                measure("signed-to-final", timing.signed, outcome.kind === "confirmed" ? undefined : outcome.kind);
                submittedAt.current = null;
              }
              revision.current = fresh.context;
              setState(fresh);
              setReadError("");
              clearPending(owner, record);
              setPending(false);
              setReceipt(outcome.kind === "confirmed" ? record.signature : null);
              const status = outcome.kind === "confirmed" ? "Confirmed on Devnet." :
                outcome.kind === "failed" ? "Devnet rejected the transaction. Account state refreshed." :
                  "Blockhash expired. Account state refreshed. Review a new transaction to retry.";
              const signer = record.signedWith ? ` Signed with ${record.signedWith}.` : "";
              const paid = paidFee === null ? "" : ` Network fee paid ${sol(paidFee)}.`;
              setFeedback({ text: status + signer + paid,
                tone: outcome.kind === "confirmed" ? "success" : "error" });
            }
          } catch {
            if (!current()) return;
            setFeedback({ text: "Could not reconcile the pending signature. Keep this page open to check its status.", tone: "error" });
          }
          return;
        }
        // A new wallet epoch still needs its first snapshot while an older review unwinds.
        if ((locked.current && revision.current !== 0) || document.visibilityState === "hidden") return;
        setPending(false);
        const fresh = await phase("snapshot", () => readState(owner, revision.current, controller.signal));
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
        running = false;
        if (current()) {
          setReading(false);
          if (queued) {
            queued = false;
            wake();
          } else {
            timer = setTimeout(wake, waiting ? (pendingPolls <= 6 ? 1500 : 4000) : 15_000);
          }
        }
      }
    }
    wakePoll.current = wake;
    function onVisible() { if (document.visibilityState === "visible") wake(); }
    document.addEventListener("visibilitychange", onVisible);
    wake();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [owner, wallet.version]);

  async function startReview(action: Action) {
    const session = wallet.sessionRef.current;
    if (!session || locked.current) return;
    const address = session.owner;
    const diagnostic = budgetDiagnostic();
    locked.current = true;
    setBusy(true);
    setReview(null);
    setReceipt(null);
    setFeedback({ text: "Preparing review · Reading the current owner account…", tone: "working" });
    let stage: keyof typeof stageErrors = "account";
    try {
      if (pendingFor(address)) throw new ReviewError("Wait for the previous transaction to reconcile.");
      const fresh = await phase("owner-review-read", () => readState(address, revision.current));
      stage = "review";
      const plan = await terminalProtocol.review(rpc, fresh, action);
      const { fee, rent, rents, maxFee, maxDebit } = await phase("review-preparation", () => terminalProtocol.prepare(rpc, plan, fresh));
      wallet.assertCurrent(session);
      setFeedback(null);
      revision.current = Math.max(revision.current, fresh.context);
      setReview({ plan, fee, rent, rents, maxFee, maxDebit, session, diagnostic, context: fresh.context, reviewedAt: performance.now() });
    } catch (error) {
      if (wallet.sessionRef.current === session) {
        setFeedback({ text: reviewFailure(error, session.wallet.name, stage), tone: "error" });
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function confirm(review: Review) {
    let plan = review.plan;
    const { session } = review;
    const started = performance.now();
    const trace = (stage: string, state?: TerminalState, slot?: bigint) => {
      if (!new URLSearchParams(window.location.search).has("rpc-metrics") ||
          new URLSearchParams(window.location.search).get("rpc-metrics") !== "1") return;
      // No keys, RPC URLs, signed packets or raw provider errors.
      console.info("terminal-execution", {
        stage, elapsedMs: Math.round(performance.now() - started), action: plan.action.kind,
        deadline: String(plan.slot), reviewedSequence: plan.trade && String(plan.trade.sequence),
        clockSlot: state && String(state.slot), context: state?.context,
        currentSequence: state && String(state.oracle.sequence), checkedSlot: slot?.toString(),
      });
    };
    const diagnostic = review.diagnostic || budgetDiagnostic();
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setFeedback({ text: "Rechecking review · Acquiring the transaction lock…", tone: "working" });
    let stage: keyof typeof stageErrors = "lock";
    try {
      wallet.assertCurrent(session);
      if (!navigator.locks?.request) throw new ReviewError("Browser transaction locking is unavailable. Use a browser with Web Locks support.");
      await navigator.locks.request(`dardo:devnet:${plan.owner}`, { ifAvailable: true }, async lock => {
        if (!lock) throw new ReviewError("Another tab holds the transaction lock. Close its review and review again.");
        if (pendingFor(plan.owner)) throw new ReviewError("Wait for the previous transaction to reconcile.");
        if (plan.trade) assertTradeConsent(performance.now() - review.reviewedAt);
        stage = "account";
        trace("owner-read-start");
        setFeedback({ text: "Rechecking review · Reading the current owner account…", tone: "working" });
        const fresh = await phase("owner-confirm-read", () => readState(plan.owner, Math.max(review.context, revision.current)));
        stage = "review";
        trace("owner-read-complete", fresh);
        if (plan.trade) {
          assertTradeConsent(performance.now() - review.reviewedAt);
          plan = await phase("fresh-trade-intent", () => refreshTradePlan(rpc, plan, fresh));
          trace("intent-refreshed", fresh);
        }
        const prepared = await phase("confirm-preparation", () => terminalProtocol.prepare(rpc, plan, fresh));
        if (prepared.fee !== review.fee || prepared.rent !== review.rent ||
            prepared.rents.some((rent, index) => rent !== review.rents[index]) ||
            prepared.maxFee !== review.maxFee || prepared.maxDebit !== review.maxDebit) {
          throw new ReviewError("Network costs changed. Review again.");
        }
        stage = "unsigned";
        setFeedback({ text: "Simulating transaction before requesting a signature…", tone: "working" });
        await phase("unsigned-simulation", () => simulate(rpc, unsignedWire(prepared.transaction), false));
        const preSignSlot = BigInt(await rpc.getSlot({ commitment: "confirmed", minContextSlot: fresh.context }));
        trace("before-wallet", undefined, preSignSlot);
        assertReviewCurrent(plan.action, plan.slot, preSignSlot);
        if (plan.trade) assertTradeConsent(performance.now() - review.reviewedAt);
        wallet.assertCurrent(session);
        stage = "wallet";
        const walletStarted = performance.now();
        let signedAt = walletStarted;
        const packet = await signReviewedTransaction(session, prepared.transaction, "solana:devnet", () => {
          setReview(null);
          if (wallet.sessionRef.current === session) {
            setFeedback({ text: `Waiting for ${session.wallet.name} · Open the extension to approve or reject.`, tone: "working" });
          }
        }, diagnostic ? rpc : undefined, () => {
          signedAt = performance.now();
          measure("wallet-interaction", walletStarted);
        });
        measure("signed-wire-validation", signedAt);
        trace("wallet-returned");
        wallet.assertCurrent(session);
        stage = "signed";
        setFeedback({ text: "Verifying and simulating the signed transaction…", tone: "working" });
        const transactionId = encodeSignature(packet.signature);
        const [height] = await Promise.all([
          rpc.getBlockHeight("confirmed"),
          phase("signed-simulation", () => simulate(rpc, packet.transaction, true, packet.firstGuard)),
        ]);
        if (height > prepared.lastValidBlockHeight) throw new ReviewError("Blockhash expired. Review again.");
        trace("signed-simulation-complete");
        const [confirmed, fee, rents] = await phase("post-sign-recheck", () => Promise.all([
          readState(plan.owner, Math.max(fresh.context, revision.current)),
          verifiedDevnetFee(rpc, packet.message),
          accountRents(rpc, plan.rentSizes),
        ]));
        trace("post-sign-state", confirmed);
        await recheckPlan(rpc, plan, confirmed);
        if (rents.some((rent, index) => rent !== review.rents[index])) {
          throw new ReviewError("Account rent changed. Review again.");
        }
        if (fee > review.maxFee || plan.debit + review.rent + fee > review.maxDebit) {
          throw new ReviewError("The signed transaction exceeds the reviewed maximum debit. Review again.");
        }
        assertWalletFunds(confirmed.walletSol, plan.debit, review.rent, fee);
        if (await rpc.getBlockHeight("confirmed") > prepared.lastValidBlockHeight) throw new ReviewError("Blockhash expired. Review again.");
        let submissionContext = confirmed.context;
        if (packet.firstGuard !== undefined) {
          await verifyDevnet(rpc);
          const verifiedSlot = await verifyLighthouseDeployment(rpc, confirmed.context);
          if (verifiedSlot === null) throw new ReviewError("The Lighthouse deployment changed or could not be verified. Report this category before retrying.");
          submissionContext = verifiedSlot;
        }
        const submissionSlot = BigInt(await rpc.getSlot({ commitment: "confirmed", minContextSlot: submissionContext }));
        trace("before-broadcast", confirmed, submissionSlot);
        assertReviewCurrent(plan.action, plan.slot, submissionSlot);
        wallet.assertCurrent(session);
        if (pendingFor(plan.owner)) throw new ReviewError("Wait for the previous transaction to reconcile.");
        stage = "broadcast";
        submittedAt.current = { owner: plan.owner, signed: signedAt, confirmation: performance.now() };
        storePending(plan.owner, { signature: transactionId, lastValidBlockHeight: prepared.lastValidBlockHeight,
          signedWith: session.wallet.name, feeLamports: Number(fee) });
        setPending(true);
        const confirming: Feedback = { text: `Confirming Devnet transaction signed with ${session.wallet.name}…`, tone: "working" };
        setFeedback(confirming);
        try {
          const submitted = await phase("broadcast", () => rpc.sendRawTransaction(packet.wire,
            { maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: submissionContext }));
          if (submitted !== transactionId) throw new Error("Unexpected RPC signature.");
        } catch {
          if (wallet.sessionRef.current === session) {
            setFeedback(previous => previous === confirming ? {
              text: `Submission status is uncertain. Checking the ${session.wallet.name} signature before any retry.`, tone: "working",
            } : previous);
          }
        } finally {
          if (submittedAt.current?.owner === plan.owner) submittedAt.current.confirmation = performance.now();
          wakePoll.current();
        }
      });
    } catch (error) {
      trace("rejected-" + stage);
      if (wallet.sessionRef.current === session) {
        const retry = diagnostic || (error instanceof ReviewError && error.message.startsWith("Wait for the previous")) ? undefined : plan.action;
        setFeedback({ text: reviewFailure(error, session.wallet.name, stage), tone: "error", retry });
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const retryReview = feedback?.retry && !pending && !busy
    ? () => { if (feedback.retry) void startReview(feedback.retry); }
    : undefined;
  const reviewDialog = review && {
    title: review.plan.title,
    description: review.diagnostic
      ? "Compute Budget diagnostic only. The wallet will ask for one signature. Dardo will discard the signed transaction without submitting it."
      : `Review this Solana Devnet transaction. ${review.session.wallet.name} will ask you to sign it. Your wallet may adjust the priority fee within the maximum shown.${review.plan.trade ? " Confirm within 60 seconds. Before requesting your signature, Dardo refreshes only the oracle sequence and execution deadline, keeping the approved price or payout, fees, funding and account limits. Once signed, these terms are immutable; execution permits at most three further oracle publications and 128 slots." : ""} It may append up to four verified Lighthouse balance checks on reviewed accounts.`,
    confirmLabel: feedback?.tone === "error" ? "Review again" : `Sign with ${review.session.wallet.name}`,
    rows: [
      ...review.plan.rows.filter(([label]) => !review.plan.trade || !["Oracle sequence", "Expires at slot"].includes(label)),
      ...(review.plan.trade ? [["Review validity", "60 seconds"], ["Execution window", "128 slots · max 3 oracle updates"]] : []),
      ["Compute limit", `${computeLimit.toLocaleString("en-US")} CU`],
      ["Estimated network fee", sol(review.fee)],
      ["Maximum network fee", sol(review.maxFee)],
      ...(review.rents.length === 2 ? [["Margin account rent", sol(review.rents[0])], ["Position account rent", sol(review.rents[1])]] :
        review.rent > 0n ? [["Account rent", sol(review.rent)]] : []),
      ["Maximum total debit", sol(review.maxDebit)],
    ] as [string, string][],
    feedback,
    busy,
    confirmDisabled: busy || (feedback?.tone === "error" && !retryReview),
    onConfirm: feedback?.tone === "error" ? retryReview ?? (() => {}) : () => void confirm(review),
  };

  return { owner, state, busy, pending, reading, readError, feedback, receipt, wallet, startReview, reviewDialog, retryReview,
    closeReview: () => { if (!locked.current) setReview(null); } };
}
