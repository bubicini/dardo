"use client";

import { useEffect, useState } from "react";
import { PRICE_MAX, type Side } from "@adaptive-perps/sdk/quote";
import { useNavigation } from "./use-navigation";
import { Header, Footer } from "./components/layout/chrome";
import { PreviewDialog } from "./components/layout/preview-dialog";
import { Landing } from "./components/landing/landing";
import { Markets } from "./components/markets/markets";
import { Protocol } from "./components/protocol/protocol";
import { Trade } from "./components/trade/trade";
import { Vaults } from "./components/vaults/vaults";
import { amount, availableLeverage, formatUnits, marginRange, openQuote, poolLocked, positionQuote, price, sol } from "./live/admission";
import { LpControls, MarginControls } from "./live/controls";
import { SOURCE_POOL } from "./live/devnet";
import { useTerminal } from "./live/use-terminal";
import { walletPicker } from "./live/wallet-picker";
import "./r07.css";

export function LiveShell() {
  const { view, navigate } = useNavigation();
  const terminal = useTerminal();
  const [picking, setPicking] = useState(false);
  const { state, owner } = terminal;
  const { wallet } = terminal;
  const [side, setSide] = useState<Side>("long");
  const [input, setInput] = useState("");
  const [requestedLeverage, setLeverage] = useState(1);
  const margin = amount(input, "sol");
  const disabled = terminal.busy || terminal.pending || wallet.switching || !state || !owner;
  const usableMark = state?.oracle.status === "Active" || state?.oracle.status === "Reduce only";
  const limit = state ? availableLeverage(state, side, margin) : 0;
  const leverage = Math.min(requestedLeverage, Math.max(1, limit));
  const maxRange = state ? marginRange(state, side, leverage) : null;
  const marketCapacity = state ? {
    ...state, margin: { free: (1n << 64n) - 1n, locked: 0n, nonce: 0n },
  } : null;
  const market = {
    symbol: state ? "TROLL" : "",
    name: state ? "Troll" : "Verified market data unavailable",
    price: usableMark ? price(state.oracle.mark) : "—",
    change: "—",
    max: marketCapacity ? Math.max(availableLeverage(marketCapacity, "long", 0n), availableLeverage(marketCapacity, "short", 0n)) : 0,
    color: "",
    watch: false,
  };
  const noData = terminal.reading ? "Reading Devnet…" : "Devnet data unavailable";
  const health = state ? (state.active ? state.oracle.status : "Market paused") : noData;
  const lpLocked = state ? poolLocked(state) : true;
  const shareValue = state && state.lpShares !== null && state.shares > 0n ? state.lpShares * state.capital / state.shares : null;
  const ratio = state?.capital ? state.reserved * 1000n / state.capital : 0n;
  const vault = {
    market: state ? "TROLL / SOL" : "Market unavailable",
    capital: state ? formatUnits(state.capital, 9) : "—",
    reserved: state ? sol(state.reserved) : "—",
    unreserved: state ? sol(state.capital - state.reserved) : "—",
    allocationWidth: `${formatUnits(ratio, 1)}%`,
    utilization: state?.capital ? `${formatUnits(ratio, 1)}%` : "—",
    withdrawable: shareValue === null ? "—" : sol(lpLocked ? 0n : shareValue),
  };
  let quote = {
    action: noData, disabled: true, notional: "—", liquidation: "—", capPrice: "—",
    loss: "—", profit: "—", fee: "—", totalFee: "—",
  };
  if (state) {
    try {
      if (owner === state.oraclePublisher) throw new Error("Oracle publisher cannot trade");
      const values = openQuote(state, side, margin, leverage);
      quote = {
        disabled: disabled || !state.walletSol, action: !state.walletSol ? "Insufficient wallet SOL" :
          terminal.pending ? "Transaction pending" : `Review ${side}`,
        notional: sol(values.notional), loss: sol(margin + values.openFee), profit: sol(values.reserve),
        liquidation: values.liquidation > 0n && values.liquidation <= PRICE_MAX ? price(values.liquidation) : "Unreachable",
        capPrice: values.capPrice > 0n && values.capPrice <= PRICE_MAX ? price(values.capPrice) : "Unreachable",
        fee: `${formatUnits(values.openFee, 9)} / ${sol(values.closeFee)}`,
        totalFee: sol(values.openFee + values.closeFee),
      };
    } catch (error) {
      quote.action = error instanceof Error ? error.message : "Quote unavailable";
    }
  }
  const positions = (state?.trades ?? []).map(position => {
    let pnl = "—";
    if (usableMark) pnl = sol(positionQuote(state!, position).pnl);
    return {
      id: String(position.nonce), market: "TROLL / SOL", side: position.side.toUpperCase(),
      size: sol(position.notional), entry: price(position.entry), pnl,
      disabled: disabled || !usableMark || !state?.walletSol || owner === state.oraclePublisher,
      reason: !usableMark ? health : undefined,
      close: () => void terminal.startReview({ kind: "close", nonce: position.nonce }),
    };
  });
  const receipt = terminal.receipt && (
    <a href={`https://explorer.solana.com/tx/${terminal.receipt}?cluster=devnet`}
      target="_blank" rel="noopener">View confirmed transaction ↗</a>
  );
  const controls = { state, disabled, review: terminal.startReview, receipt: terminal.receipt };
  const status = wallet.error || terminal.feedback?.text ||
    (terminal.pending ? "Checking the previous transaction…" : terminal.readError);
  const canDismissNotice = !wallet.error && !terminal.pending && !terminal.busy && terminal.feedback?.tone === "success";
  const noticeKey = `${owner ?? ""}:${terminal.receipt ?? ""}:${status ?? ""}`;
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!canDismissNotice || !status) return;
    const timer = setTimeout(() => setDismissedNotice(noticeKey), 10_000);
    return () => clearTimeout(timer);
  }, [canDismissNotice, noticeKey, status]);
  useEffect(() => { if (terminal.receipt) setInput(""); }, [terminal.receipt]);

  return (
    <div className="r07 r07-live">
      <Header view={view} navigate={navigate} onWallet={() => setPicking(true)}
        wallet={{ owner, name: wallet.session?.wallet.name, busy: wallet.switching }} />
      {status && !terminal.reviewDialog && (!canDismissNotice || dismissedNotice !== noticeKey) && (
        <div className="transaction-notice" data-tone={wallet.error ? "error" : terminal.feedback?.tone} role="status">
          <span>{status}</span>
          {canDismissNotice && <button type="button" className="notice-close" aria-label="Dismiss notification" onClick={() => setDismissedNotice(noticeKey)}>×</button>}
          {receipt}
          {terminal.retryReview && <button type="button" onClick={terminal.retryReview}>Review again</button>}
        </div>
      )}
      <main>
        <Trade active={view === "trade"} openInterest={state ? sol(state.longOi + state.shortOi) : "—"}
          health={health}
          picker={{ active: view === "trade", market, markets: state ? [market] : [], onSelect: () => {} }}
          chart={{ active: view === "trade", market, candles: [], depthRows: [],
            liveDepth: usableMark ? sol(state.oracle.depth) : "Unavailable", onRisk: () => navigate("risk") }}
          positions={{ live: { rows: positions, empty: !owner ? "Connect a wallet to view positions" :
            !state ? noData : "No open positions", activity: receipt } }}
          ticket={{
            side, margin: input, available: state?.margin ? sol(state.margin.free) : "—",
            leverage, limit, quote, onSide: setSide, onMargin: setInput, onLeverage: setLeverage,
            maxEnabled: Boolean(maxRange),
            onMax: () => { if (maxRange) setInput(formatUnits(maxRange.upper, 9)); },
            onReview: () => void terminal.startReview({ kind: "open", side, margin, leverage }),
            session: state?.session?.active && state.session.expires > state.slot ? "Active grant · wallet signing" : "Wallet signing",
            walletActions: <MarginControls key={owner} {...controls} />,
          }} />
        <Landing active={view === "landing"} navigate={navigate} live />
        <Markets active={view === "markets"} navigate={navigate} markets={state ? [market] : []}
          onTrade={() => navigate("trade")} />
        <Vaults active={view === "vaults"} navigate={navigate} example={vault}
          status={!state ? "Unavailable" : lpLocked ? "Locked" : "Open"}
          controls={<LpControls key={owner} {...controls} />} />
        <Protocol active={view === "risk"} navigate={navigate} diagnostics={state ? (
          <div className="stack">
            <p>PumpSwap Mainnet source → Devnet relay · {state.oracle.status}</p>
            <p className="break">{SOURCE_POOL.toBase58()}</p>
            <p>Confirmed slot {String(state.slot)} · sequence {String(state.oracle.sequence)}.
              Observation age {state.oracle.observed > 0n ? `${state.clockTime - state.oracle.observed}s` : "unavailable"}.</p>
            <p>Pool depth {usableMark ? sol(state.oracle.depth) : "unavailable"} · volatility {usableMark ? `${state.oracle.volatility} bps` : "unavailable"}.</p>
            <p>Long OI {sol(state.longOi)} · Short OI {sol(state.shortOi)} · Reserved {sol(state.reserved)}.</p>
          </div>
        ) : <p>{noData}</p>} />
      </main>
      <Footer navigate={navigate} />
      <PreviewDialog content={picking ? walletPicker(wallet, () => setPicking(false)) :
        terminal.reviewDialog && { ...terminal.reviewDialog,
          compactReview: !terminal.reviewDialog.description.startsWith("Compute Budget diagnostic only"),
          description: terminal.reviewDialog.description.startsWith("Compute Budget diagnostic only") ? terminal.reviewDialog.description :
            "Review the amounts below before signing on Solana Devnet. Your wallet may adjust priority within the displayed maximum and append up to four verified Lighthouse balance checks.",
          onSwitchWallet: () => {
          terminal.closeReview();
          setPicking(true);
        } }} onClose={() => { setPicking(false); terminal.closeReview(); }} />
    </div>
  );
}
