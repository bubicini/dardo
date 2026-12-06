"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { encodeSignature } from "@adaptive-perps/sdk/instructions";
import { sol, compactSol } from "./admission";
import { readActivity, rememberActivity, mergeActivity, validFact, type Activity } from "./activity";
import { tradeFact } from "./history-receipt";
import { reportFailure, type ClientReason, type ClientStage } from "./diagnostic-events";
import { DEFAULT_MINT, terminalConnection, verifyDevnet } from "./devnet";
import { verifyLighthouseDeployment } from "./lighthouse";
import { terminalProtocol } from "./protocol";
import type { TerminalState } from "./state";
import { accountRents, assertReviewCurrent, assertTradeConsent, assertWalletFunds, refreshTradePlan, recheckPlan, ReviewError, simulate, type Action, type Plan } from "./transaction";
import { clearPending, confirmedReceipt, pendingFor, statusOf, storePending } from "./wallet";
import { computeLimit, maximumNetworkFee, unsignedWire, verifiedDevnetFee } from "./reviewed-wire";
import type { OpeningCosts } from "./wallet-opening-budget";
import { decodeTerminal } from "./wire";
import { retryOwnerSnapshot } from "./owner-read-retry";
import { useWalletSession } from "./use-wallet-session";
import { revokeHybridWalletSession } from "../hybrid-wallet-adapter.mjs";
import { signReviewedTransaction, WalletSignatureError, type WalletName, type WalletSession } from "./wallet-provider";

const budgetDiagnostic = () => new URLSearchParams(window.location.search).get("wallet-budget-diagnostic") === "1";
const snapshotLifetime = 35_000;
const reviewTotals = new Set(["Margin", "Position size", "Minimum payout", "Payout destination", "Maximum entry · SOL", "Minimum entry · SOL",
  "Maximum open fee", "Reserved profit cap", "Margin deposit from wallet", "Amount", "Minimum assets", "Maximum network fee", "Maximum total debit"]);
class SnapshotUnavailable extends Error {
  constructor(readonly status: number) { super("Verified Devnet data is unavailable."); }
}

function failureReason(error: unknown): ClientReason {
  if (error instanceof ReviewError || error instanceof WalletSignatureError) return "verification";
  const code = error instanceof SnapshotUnavailable ? error.status : (error as { code?: number } | null)?.code;
  if (code === 4001) return "wallet-rejected";
  if (code === 429) return "rate-limited";
  if (code === 503 || code === 502) return "rpc-unavailable";
  if (code === 504 || (error instanceof DOMException && error.name === "TimeoutError")) return "timeout";
  return error instanceof TypeError ? "transport" : "unknown";
}

async function phase<T>(name: ClientStage, operation: () => Promise<T>) {
  const started = performance.now();
  try {
    return await operation();
  } catch (error) {
    reportFailure(name, failureReason(error), performance.now() - started);
    throw error;
  }
}

async function readState(owner: string | null, minContextSlot: number, mint: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ minContextSlot: String(minContextSlot) });
  if (mint !== DEFAULT_MINT) params.set("mint", mint);
  if (owner) params.set("owner", owner);
  const deadline = AbortSignal.timeout(17_000);
  const response = await fetch(`/api/terminal?${params}`, {
    cache: "no-store", signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (!response.ok) throw new SnapshotUnavailable(response.status);
  const result = decodeTerminal(await response.text());
  if (result.owner !== owner || result.mint !== mint || result.context < minContextSlot) throw new Error("The wallet snapshot changed.");
  return result;
}

type Selection = { mint: string; enabled: boolean };

type Review = {
  selection: Selection;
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

export function useTerminal(initialHybridMint?: string, privateHybrid=false) {
  const [mint, setMint] = useState(initialHybridMint ?? DEFAULT_MINT);
  const [enabled, setEnabled] = useState(!initialHybridMint);
  const selection = useRef<Selection>({ mint: initialHybridMint ?? DEFAULT_MINT, enabled: !initialHybridMint });
  const rpc = useMemo(() => terminalConnection(mint), [mint]);
  const [state, setState] = useState<TerminalState | null>(null);
  const [watchBalance, setWatchBalance] = useState<{ owner: string; version: number; lamports: bigint; at: number } | null>(null);
  const [unregistered, setUnregistered] = useState(false);
  const [reading, setReading] = useState(true);
  const [stale, setStale] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const revision = useRef(0);
  const lastVerified = useRef<number | null>(null);
  const unavailable = useRef(false);
  const wakePoll = useRef<() => void>(() => {});

  function invalidate() {
    revision.current = 0;
    setState(null);
    setWatchBalance(null);
    setUnregistered(false);
    setReview(null);
    setReceipt(null);
    setActivity([]);
    setPending(false);
    setFeedback(null);
    lastVerified.current = null;
    unavailable.current = false;
    setVerifiedAt(null);
    setStale(false);
    setReading(true);
  }
  const wallet = useWalletSession("solana:devnet", invalidate, () => verifyDevnet(terminalConnection()), privateHybrid ? owner=>{void revokeHybridWalletSession(owner);} : undefined);
  function selectMarket(next: string, executable: boolean) {
    if (locked.current) return false;
    if (selection.current.mint === next && selection.current.enabled === executable) return true;
    selection.current = { mint: next, enabled: executable };
    invalidate();
    setMint(next);
    setEnabled(executable);
    return true;
  }
  function assertMarket(expected: string) {
    if (selection.current.mint !== expected || !selection.current.enabled) throw new ReviewError("The selected market changed. Review again.");
  }
  const owner = wallet.session?.owner ?? null;
  const costKey = owner && enabled ? `${owner}:${mint}:${wallet.version}` : null;
  const [openingCostSnapshot, setOpeningCostSnapshot] = useState<{ key: string; costs: OpeningCosts } | null>(null);
  const openingCosts = costKey && openingCostSnapshot?.key === costKey ? openingCostSnapshot.costs : null;
  // Rent is a network quote, not a hardcoded deposit requirement. Read once per
  // wallet/market session; the signed review always rechecks the exact rents.
  useEffect(() => {
    if (!costKey) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function load(attempt: number) {
      try {
        await verifyDevnet(rpc);
        const [marginRent, positionRent] = await accountRents(rpc, [96, 137]);
        if (!cancelled && costKey) setOpeningCostSnapshot({ key: costKey, costs: { marginRent, positionRent, maxFee: maximumNetworkFee } });
      } catch {
        if (!cancelled && attempt < 2) retry = setTimeout(() => void load(attempt + 1), 2000 * (attempt + 1));
      }
    }
    void load(0);
    return () => { cancelled = true; if (retry !== undefined) clearTimeout(retry); };
  }, [costKey, rpc]);

  function loseConnection() {
    unavailable.current = true;
    setStale(true);
  }

  function acceptSnapshot(fresh: TerminalState) {
    if (fresh.context < revision.current) return;
    revision.current = fresh.context;
    const now = Date.now();
    lastVerified.current = now;
    unavailable.current = false;
    setState(fresh);
    setUnregistered(false);
    setVerifiedAt(now);
    setStale(false);
  }

  function canReview() {
    return !unavailable.current && lastVerified.current !== null && Date.now() - lastVerified.current < snapshotLifetime;
  }

  async function readOwner(session: WalletSession, floor: number) {
    const previous = lastVerified.current;
    try {
      const fresh = await retryOwnerSnapshot({
        read: () => readState(session.owner, Math.max(floor, revision.current), mint),
        validate: () => { assertMarket(mint); wallet.assertCurrent(session); },
        retryable: error => error instanceof SnapshotUnavailable
          ? [429, 502, 503, 504].includes(error.status)
          : error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError"),
        onRetry: () => setFeedback({ text: "Reconnecting to Devnet · Retrying account read…", tone: "working" }),
      });
      assertMarket(mint);
      wallet.assertCurrent(session);
      if (fresh.context < revision.current) throw new ReviewError("A newer account snapshot arrived. Review again.");
      acceptSnapshot(fresh);
      return fresh;
    } catch (error) {
      if (wallet.sessionRef.current === session && lastVerified.current === previous) loseConnection();
      throw error;
    }
  }

  useEffect(() => {
    if (verifiedAt === null) return;
    const timer = setTimeout(() => {
      if (lastVerified.current === verifiedAt) loseConnection();
    }, Math.max(0, snapshotLifetime - (Date.now() - verifiedAt)));
    return () => clearTimeout(timer);
  }, [verifiedAt]);

  useEffect(() => {
    const controller = new AbortController();
    const selected = selection.current;
    const generation = wallet.epoch.current;
    const current = () => !controller.signal.aborted && selection.current === selected && generation === wallet.epoch.current;
    let timer: ReturnType<typeof setTimeout>;
    let running = false, queued = false, pendingPolls = 0, failures = 0, lastRead = -Infinity;
    if (owner && enabled) {
      setActivity(readActivity(owner, mint));
      // Optional owner-scoped, locally prepared history from finalized receipts.
      // No upstream requests are made by this route.
      const marketQuery = mint === DEFAULT_MINT ? "" : `&mint=${encodeURIComponent(mint)}`;
      void fetch(`/api/terminal/history?owner=${encodeURIComponent(owner)}${marketQuery}`, {
        cache: "no-store", signal: controller.signal,
      }).then(response => response.ok ? response.json() : null).then(value => {
        if (!current() || !Array.isArray(value) || value.length > 20) return;
        const rows = value.filter((row): row is Activity => row && typeof row.signature === "string" &&
          /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(row.signature) &&
          Number.isSafeInteger(row.confirmedAt) && row.confirmedAt > 0 && row.confirmedAt <= Date.now() &&
          (row.label === "Open position" || row.label === "Close position") && validFact(row.trade));
        if (rows.length) setActivity(mergeActivity(owner, rows, mint));
      }).catch(() => {});
    }
    function wake() {
      if (!current()) return;
      clearTimeout(timer);
      if (running) { queued = true; return; }
      void poll();
    }
    async function poll() {
      running = true;
      let waiting = false;
      const previous = lastVerified.current;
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
              const origin = record.mint ?? DEFAULT_MINT;
              setFeedback({ text: "Reconciling the transaction with confirmed account balances…", tone: "working" });
              const [fresh, confirmedTx] = await phase("reconciliation", () => Promise.all([
                readState(owner, Math.max(revision.current, outcome.slot ?? 0), origin, controller.signal),
                outcome.kind === "confirmed" ? confirmedReceipt(origin === mint ? rpc : terminalConnection(origin), record, owner, outcome.slot) : null,
              ]));
              const paidFee = confirmedTx?.meta ? BigInt(confirmedTx.meta.fee) : null;
              const fact = confirmedTx ? await tradeFact(rpc, confirmedTx, owner, new PublicKey(origin)) : undefined;
              if (!current()) return;
              waiting = false;
              pendingPolls = 0;
              if (mint === origin && enabled) acceptSnapshot(fresh);
              clearPending(owner, record);
              setPending(false);
              if (mint === origin && enabled) setReceipt(outcome.kind === "confirmed" ? record.signature : null);
              if (outcome.kind === "confirmed") {
                const rows = rememberActivity(owner, record.signature, record.action, fact, origin);
                if (mint === origin && enabled) setActivity(rows);
              }
              const status = outcome.kind === "confirmed" ? "Confirmed on Devnet." :
                outcome.kind === "failed" ? "Devnet rejected the transaction. Account state refreshed." :
                  "Blockhash expired. Account state refreshed. Review a new transaction to retry.";
              const signer = record.signedWith ? ` Signed with ${record.signedWith}.` : "";
              const paid = paidFee === null ? "" : ` Network fee paid ${compactSol(paidFee)}.`;
              setFeedback({ text: status + signer + paid,
                tone: outcome.kind === "confirmed" ? "success" : "error" });
              return;
            }
          } catch {
            if (!current()) return;
            loseConnection();
            setFeedback({ text: "Could not reconcile the pending signature. Keep this page open to check its status.", tone: "error" });
          }
          if (Date.now() - lastRead < 15_000) return;
        }
        // A new wallet epoch still needs its first snapshot while an older review unwinds.
        if (document.visibilityState === "hidden") return;
        if (!enabled) {
          // Use the existing private registered-market read path when browsing
          // an unregistered mint; never forward a watch-only mint to the RPC.
          if (owner) {
            if(initialHybridMint){
              const response=await fetch("/api/hybrid/balance?owner="+encodeURIComponent(owner),{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
              if(!response.ok)throw new SnapshotUnavailable(response.status);
              const fresh=await response.json();
              if(!current())return;
              if(fresh?.ok!==true||fresh.owner!==owner||fresh.executionAuthorized!==false||!Number.isSafeInteger(fresh.context)||fresh.context<=0||typeof fresh.lamports!=="string"||!/^\d{1,20}$/.test(fresh.lamports)||BigInt(fresh.lamports)>(1n<<64n)-1n)throw Error("Invalid hybrid wallet balance");
              setWatchBalance({owner,version:wallet.version,lamports:BigInt(fresh.lamports),at:Date.now()});
            }else{
              const fresh = await readState(owner, 0, DEFAULT_MINT, controller.signal);
              if (!current()) return;
              setWatchBalance(fresh.owner === owner && fresh.walletSol !== null ?
                { owner, version: wallet.version, lamports: fresh.walletSol, at: Date.now() } : null);
            }
            failures = 0;
          }
          return;
        }
        if (locked.current && revision.current !== 0) return;
        if (!waiting) setPending(false);
        lastRead = Date.now();
        const fresh = await readState(owner, revision.current, mint, controller.signal);
        if (!current()) return;
        failures = 0;
        acceptSnapshot(fresh);
      } catch (error) {
        if (!current()) return;
        failures++;
        if (!enabled) setWatchBalance(null);
        if (error instanceof SnapshotUnavailable && error.status === 404) {
          setUnregistered(true);
          setState(null);
          lastVerified.current = null;
          setVerifiedAt(null);
          setStale(false);
        } else if (lastVerified.current === previous) loseConnection();
      } finally {
        running = false;
        if (current()) {
          setReading(false);
          if (queued) {
            queued = false;
            wake();
          } else {
            timer = setTimeout(wake, waiting ? (pendingPolls <= 6 ? 1500 : 4000) :
              failures ? Math.min(15_000, 3000 * 2 ** Math.min(failures - 1, 3)) : 15_000);
          }
        }
      }
    }
    wakePoll.current = wake;
    function onVisible() { if (document.visibilityState === "visible") wake(); }
    function onOffline() { if (current()) loseConnection(); }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", wake);
    window.addEventListener("offline", onOffline);
    wake();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", onOffline);
    };
  }, [owner, wallet.version, mint, enabled, rpc, initialHybridMint]);

  async function startReview(action: Action) {
    const session = wallet.sessionRef.current;
    if (!session || selection.current.mint !== mint || !selection.current.enabled || locked.current || !canReview()) return;
    const reviewedSelection = selection.current;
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
      const fresh = await phase("owner-read", () => readOwner(session, revision.current));
      stage = "review";
      const plan = await terminalProtocol.review(rpc, fresh, action);
      const { fee, rent, rents, maxFee, maxDebit } = await phase("prepare", () => terminalProtocol.prepare(rpc, plan, fresh));
      wallet.assertCurrent(session);
      setFeedback(null);
      revision.current = Math.max(revision.current, fresh.context);
      setReview({ selection: reviewedSelection, plan, fee, rent, rents, maxFee, maxDebit, session, diagnostic, context: fresh.context, reviewedAt: performance.now() });
    } catch (error) {
      if (wallet.sessionRef.current === session) {
        setFeedback({ text: reviewFailure(error, session.wallet.name, stage), tone: "error",
          retry: stage === "account" && action.kind === "close" && !pendingFor(address) ? action : undefined });
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function confirm(review: Review) {
    let plan = review.plan;
    const { session } = review;
    const diagnostic = review.diagnostic || budgetDiagnostic();
    if (locked.current || selection.current !== review.selection || !canReview()) return;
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
        setFeedback({ text: "Rechecking review · Reading the current owner account…", tone: "working" });
        const fresh = await phase("owner-read", () => readOwner(session, Math.max(review.context, revision.current)));
        stage = "review";
        if (plan.trade) {
          assertTradeConsent(performance.now() - review.reviewedAt);
          plan = await phase("prepare", () => refreshTradePlan(rpc, plan, fresh));
        }
        const prepared = await phase("prepare", () => terminalProtocol.prepare(rpc, plan, fresh));
        if (prepared.fee !== review.fee || prepared.rent !== review.rent ||
            prepared.rents.some((rent, index) => rent !== review.rents[index]) ||
            prepared.maxFee !== review.maxFee || prepared.maxDebit !== review.maxDebit) {
          throw new ReviewError("Network costs changed. Review again.");
        }
        stage = "unsigned";
        setFeedback({ text: "Simulating transaction before requesting a signature…", tone: "working" });
        await phase("unsigned-simulation", () => simulate(rpc, unsignedWire(prepared.transaction), false));
        const preSignSlot = BigInt(await rpc.getSlot({ commitment: "confirmed", minContextSlot: fresh.context }));
        assertReviewCurrent(plan.action, plan.slot, preSignSlot);
        if (plan.trade) assertTradeConsent(performance.now() - review.reviewedAt);
        wallet.assertCurrent(session);
        assertMarket(plan.mint);
        stage = "wallet";
        const packet = await phase("wallet", () => signReviewedTransaction(session, prepared.transaction, "solana:devnet", () => {
          setReview(null);
          if (wallet.sessionRef.current === session) {
            setFeedback({ text: `Waiting for ${session.wallet.name} · Open the extension to approve or reject.`, tone: "working" });
          }
        }, diagnostic ? rpc : undefined));
        wallet.assertCurrent(session);
        stage = "signed";
        setFeedback({ text: "Verifying and simulating the signed transaction…", tone: "working" });
        const transactionId = encodeSignature(packet.signature);
        const [height] = await Promise.all([
          phase("signed-height", () => rpc.getBlockHeight("confirmed")),
          phase("signed-simulation", () => simulate(rpc, packet.transaction, true, packet.firstGuard)),
        ]);
        if (height > prepared.lastValidBlockHeight) throw new ReviewError("Blockhash expired. Review again.");
        const [confirmed, fee, rents] = await Promise.all([
          phase("signed-owner", () => readOwner(session, Math.max(fresh.context, revision.current))),
          phase("signed-fee", () => verifiedDevnetFee(rpc, packet.message)),
          phase("signed-rent", () => accountRents(rpc, plan.rentSizes)),
        ]);
        await phase("signed-terms", async () => {
          await recheckPlan(rpc, plan, confirmed);
          if (rents.some((rent, index) => rent !== review.rents[index])) {
            throw new ReviewError("Account rent changed. Review again.");
          }
          if (fee > review.maxFee || plan.debit + review.rent + fee > review.maxDebit) {
            throw new ReviewError("The signed transaction exceeds the reviewed maximum debit. Review again.");
          }
          assertWalletFunds(confirmed.walletSol, plan.debit, review.rent, fee);
        });
        await phase("signed-height", async () => {
          if (await rpc.getBlockHeight("confirmed") > prepared.lastValidBlockHeight) throw new ReviewError("Blockhash expired. Review again.");
        });
        let submissionContext = confirmed.context;
        if (packet.firstGuard !== undefined) {
          submissionContext = await phase("lighthouse", async () => {
            await verifyDevnet(rpc);
            const verifiedSlot = await verifyLighthouseDeployment(rpc, confirmed.context);
            if (verifiedSlot === null) throw new ReviewError("The Lighthouse deployment changed or could not be verified. Report this category before retrying.");
            return verifiedSlot;
          });
        }
        await phase("final-slot", async () => {
          const submissionSlot = BigInt(await rpc.getSlot({ commitment: "confirmed", minContextSlot: submissionContext }));
          assertReviewCurrent(plan.action, plan.slot, submissionSlot);
        });
        wallet.assertCurrent(session);
        if (pendingFor(plan.owner)) throw new ReviewError("Wait for the previous transaction to reconcile.");
        assertMarket(plan.mint);
        stage = "broadcast";
        storePending(plan.owner, { mint: plan.mint, signature: transactionId, lastValidBlockHeight: prepared.lastValidBlockHeight,
          signedWith: session.wallet.name, feeLamports: Number(fee), action: plan.action.kind });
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
          wakePoll.current();
        }
      });
    } catch (error) {
      if (wallet.sessionRef.current === session) {
        const retry = diagnostic || (error instanceof ReviewError && error.message.startsWith("Wait for the previous")) ? undefined : plan.action;
        setFeedback({ text: reviewFailure(error, session.wallet.name, stage), tone: "error", retry });
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const retryReview = feedback?.retry && !stale && !pending && !busy
    ? () => { if (feedback.retry) void startReview(feedback.retry); }
    : undefined;
  const rows: [string, string][] = review ? [
    ...review.plan.rows.filter(([label]) => !review.plan.trade || !["Oracle sequence", "Expires at slot"].includes(label)),
    ...(review.plan.trade ? [["Review validity", "60 seconds"], ["Execution window", "128 slots · max 3 oracle updates"]] as [string, string][] : []),
    ["Compute limit", `${computeLimit.toLocaleString("en-US")} CU`],
    ["Estimated network fee", sol(review.fee)],
    ["Maximum network fee", sol(review.maxFee)],
    ...(review.rents.length === 2 ? [["Margin account rent", sol(review.rents[0])], ["Position account rent", sol(review.rents[1])]] as [string, string][] :
      review.rent > 0n ? [["Account rent", sol(review.rent)]] as [string, string][] : []),
    ["Maximum total debit", sol(review.maxDebit)],
  ] : [];
  const reviewDialog = review && {
    title: review.plan.title,
    description: review.diagnostic
      ? "Compute Budget diagnostic only. The wallet will ask for one signature. Dardo will discard the signed transaction without submitting it."
      : review.plan.trade ? "Confirm within 60 seconds. Quote timing refreshes before signing. Your limits stay fixed." : "Review the amounts before signing on Devnet.",
    confirmLabel: feedback?.tone === "error" ? "Review again" : `Sign with ${review.session.wallet.name}`,
    rows: review.diagnostic ? rows : rows.filter(([label]) => reviewTotals.has(label)),
    details: review.diagnostic ? undefined : rows.filter(([label]) => !reviewTotals.has(label)),
    detailNote: "Your wallet may adjust network fees within the stated maximum and add verified Lighthouse balance checks.",
    compact: !review.diagnostic,
    isTrade: Boolean(review.plan.trade),
    feedback: stale && !feedback ? { text: "Waiting for verified Devnet data.", tone: "error" as const } : feedback,
    busy,
    confirmDisabled: stale || busy || (feedback?.tone === "error" && !retryReview),
    onConfirm: feedback?.tone === "error" ? retryReview ?? (() => {}) : () => void confirm(review),
  };

  const walletBalance = !owner ? null : enabled
    ? state?.owner === owner && !stale ? state.walletSol : null
    : watchBalance?.owner === owner && watchBalance.version === wallet.version && Date.now() - watchBalance.at < 30000
      ? watchBalance.lamports : null;
  return { mint, selectMarket, owner, state, busy, pending, reading, unregistered, stale, verifiedAt, feedback, receipt, activity, wallet, walletBalance, openingCosts, startReview, reviewDialog, retryReview,
    closeReview: () => { if (!locked.current) setReview(null); } };
}
