"use client";

import { useEffect, useRef, useState } from "react";
import { HYBRID_TERMS } from "@adaptive-perps/sdk/hybrid-math";
import { PRICE_MAX, quote as protocolQuote, type Side } from "@adaptive-perps/sdk/quote";
import { useNavigation } from "./use-navigation";
import { Header, Footer } from "./components/layout/chrome";
import { PreviewDialog } from "./components/layout/preview-dialog";
import { Landing } from "./components/landing/landing";
import { Markets } from "./components/markets/markets";
import { Protocol } from "./components/protocol/protocol";
import { Trade } from "./components/trade/trade";
import { HybridReviewTicket } from "./hybrid-review-ticket";
import type { HybridInventory } from "./hybrid-review-client.mjs";
import { NativeChart } from "./components/trade/native-chart";
import { Vaults } from "./components/vaults/vaults";
import { amount, availableLeverage, compactSol, formatUnits, liquidationLevel, marginRange, openQuote, poolLocked, positionQuote } from "./live/admission";
import { LpControls, MarginControls } from "./live/controls";
import { walletOpeningBudget } from "./live/wallet-opening-budget";
import { useTerminal } from "./live/use-terminal";
import { closedPositions } from "./live/activity";
import { walletPicker } from "./live/wallet-picker";
import { DEFAULT_MINT } from "./live/devnet";
import { TCG_MINT } from "./live/tcg-pilot";
import { useCatalog, type Token } from "./live/market-data";
import { nativePriceText, validUsdCap, usdCapText, marketLevelText } from "./live/commercial-caps";
import type { PreviewMarket } from "./preview/fixtures";
import "./r07.css";

const executionMint = DEFAULT_MINT;
// Display-only labels for the three reviewed V4 pilot mints. Catalog metadata
// takes precedence; these labels confer no market registration or permissions.
const pilotSymbols: Readonly<Record<string,string>> = Object.freeze({
  "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM": "CLAUDIA",
  "4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump": "mihao",
  "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump": "NIO",
});

export function LiveShell({ hybridMints = [], hybridExecution = false, hybridOnly = false }: { hybridMints?: string[]; hybridExecution?: boolean; hybridOnly?: boolean } = {}) {
  const { view, navigate } = useNavigation();
  const terminal = useTerminal(hybridOnly ? hybridMints[0] : undefined,hybridMints.length>0);
  const catalog = useCatalog(terminal.mint);

  const [selected, setSelected] = useState<PreviewMarket | null>(null);
  const hybridMode = hybridMints.includes(terminal.mint);
  const [hybridInventory,setHybridInventory]=useState<HybridInventory|null>(null);
  const hybridSnapshot=hybridInventory?.mint===terminal.mint&&hybridInventory.owner===terminal.owner?hybridInventory:null;
  const hybridSummary=hybridSnapshot?.market;
  // Also disable legacy review/polling for an initially selected hybrid mint.
  useEffect(() => { if (hybridMode) terminal.selectMarket(terminal.mint, false); }, [hybridMode, terminal.mint]);
  const watchOnly = !hybridMode && (hybridOnly || (selected !== null && !catalog.configured.includes(selected.mint ?? "")));
  const [picking, setPicking] = useState(false);
  const { owner, stale } = terminal;
  const state = terminal.state?.owner === owner && terminal.state?.mint === terminal.mint && !watchOnly && !hybridMode ? terminal.state : null;
  const { wallet } = terminal;
  const [side, setSide] = useState<Side>("long");
  const [input, setInput] = useState("");
  const [requestedLeverage, setLeverage] = useState(1);
  const margin = amount(input, "sol");
  const disabled = stale || terminal.busy || terminal.pending || wallet.switching || !state || !owner;
  const usableMark = state?.oracle.status === "Active" || state?.oracle.status === "Reduce only";
  const reserveExhausted = Boolean(state && state.profitPolicy &&
    (state.reserved >= state.profitPolicy.maxTotalReserved ||
     state.reserved * 10_000n >= state.capital * state.profitPolicy.utilization));
  const limit = state ? availableLeverage(state, side, margin) : 0;
  const leverage = Math.min(requestedLeverage, Math.max(1, limit));
  const budget = state && owner && !stale ? walletOpeningBudget(state.walletSol, state.margin?.free ?? 0n, Boolean(state.margin), terminal.openingCosts) : null;
  const maxRange = state && budget?.canPayOverhead ? marginRange({ ...state, walletSol: budget.walletSpendable }, side, leverage) : null;
  const marketCapacity = state ? {
    ...state, margin: { free: (1n << 64n) - 1n, locked: 0n, nonce: 0n },
  } : null;
  const registered: PreviewMarket = {
    mint: executionMint,
    symbol: "TROLL",
    name: "Troll",
    price: "—",
    change: "—",
    max: 0,
    color: "",
    watch: false,
  };
  const discovery = catalog.markets;
  const nativeMarket=catalog.markets.find(t=>t.mint===terminal.mint);
  const capBasis=nativeMarket?.usdCap;
  const usdMode=validUsdCap(capBasis);
  const compactNumber=(n:number)=>Number.isFinite(n)&&n>=0?new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n):"—";
  function catalogStats(token:Token|undefined){
    const cap=token?.usdCap,usd=validUsdCap(cap),r=token?.reference;
    const fresh=!!r&&typeof r.observedAt==="number"&&Math.abs(Date.now()-r.observedAt)<=120000;
    const ageSeconds=typeof token?.time==="number"?Math.floor(Date.now()/1000-token.time):NaN;
    const poolAge=Number.isFinite(ageSeconds)&&ageSeconds>=0?(ageSeconds>=86400?Math.floor(ageSeconds/86400)+"d":ageSeconds>=3600?Math.floor(ageSeconds/3600)+"h":Math.floor(ageSeconds/60)+"m"):"—";
    const liq=fresh&&r?.base&&r.quote&&typeof token?.decimals==="number"?Number(r.base)/10**token.decimals*Number(r.price)/1e18+Number(r.quote)/1e9:NaN;
    const v=token?.indexedVolume24h,volume=v?.lamports!=null?Number(v.lamports)/1e9:NaN;
    const money=(n:number)=>Number.isFinite(n)&&n>=0?(usd?(n===0?"$0":usdCapText(n*cap.solUsd)):compactNumber(n)+" SOL"):"—";
    const bps=token?.change24hBps!=null?Number(token.change24hBps):NaN;
    return {unitPrice:fresh?nativePriceText(r?.price):"—",poolAge,liquidity:money(liq),volume24h:Number.isFinite(volume)?(v?.complete?"":"~")+money(volume):"—",change:Number.isFinite(bps)?(bps>=0?"+":"")+(bps/100).toFixed(2)+"%":"—"};
  }
  const elapsed=typeof nativeMarket?.time==="number"?Math.floor(Date.now()/1000-nativeMarket.time):NaN;
  const age=Number.isFinite(elapsed)&&elapsed>=0?(elapsed>=365*86400?(Math.round(elapsed/(365*86400)*10)/10)+"Y":elapsed>=86400?Math.floor(elapsed/86400)+"D":elapsed>=3600?Math.floor(elapsed/3600)+"h":Math.floor(elapsed/60)+"m"):"—";
  const reference=nativeMarket?.reference;
  const freshReference=reference&&typeof reference.observedAt==="number"&&Math.abs(Date.now()-reference.observedAt)<=120000;
  const volume=nativeMarket?.indexedVolume24h;
  const verifiedHybridMark=hybridSnapshot && ["Active","Reduce only"].includes(hybridSnapshot.oracleStatus) ? hybridSummary?.mark : undefined;
  const stats=catalogStats(nativeMarket);
  const marketStats={price:freshReference?nativePriceText(reference?.price):nativePriceText(verifiedHybridMark),age,volume:stats.volume24h,volumePartial:volume?.complete!==true,liquidity:stats.liquidity};
  const marketRows: PreviewMarket[] = [{...registered,...catalogStats(discovery.find(t=>t.mint===executionMint)),price:validUsdCap(discovery.find(t=>t.mint===executionMint)?.usdCap)?usdCapText(discovery.find(t=>t.mint===executionMint)!.usdCap!.marketCapUsd):"—",metadataUri:discovery.find(t=>t.mint===executionMint)?.metadataUri}, ...discovery.filter(token => token.mint !== executionMint).map(token => ({
    mint: token.mint, symbol: token.symbol, name: token.name, metadataUri:token.metadataUri, watchOnly: hybridOnly || !catalog.configured.includes(token.mint), watch: false,
    price: validUsdCap(token.usdCap)?usdCapText(token.usdCap.marketCapUsd):"—", ...catalogStats(token), max: 0, color: "",
  }))];
  for (const mint of [...new Set([...catalog.configured, ...hybridMints])]) {
    if (!marketRows.some(row => row.mint === mint)) marketRows.push({
      mint, symbol: mint===TCG_MINT ? "TCG" : (hybridMints.includes(mint) && pilotSymbols[mint]) || mint.slice(0, 6), name: mint===TCG_MINT ? "TCG" : (hybridMints.includes(mint) && pilotSymbols[mint]) || mint, price: "—", change: "—", max: 0, color: "", watch: false,
    });
  }
  for (const row of marketRows) if (row.mint && hybridMints.includes(row.mint)) row.watchOnly = false;
  if(hybridOnly) for(const row of marketRows) if(!row.mint || !hybridMints.includes(row.mint)) row.watchOnly=true;
  const market = { ...(marketRows.find(row => row.mint === terminal.mint) ?? selected ?? registered),
    price: usdMode?usdCapText(capBasis.marketCapUsd):nativePriceText(hybridSummary?.mark ?? catalog.markets.find(t=>t.mint===terminal.mint)?.reference?.price),
    max: hybridMode ? hybridSummary?.riskCap??0 : state && !stale && state.active && state.oracle.status === "Active" && reserveExhausted && state.profitPolicy
      ? Math.min(state.cap, state.profitPolicy.maxLeverage)
      : marketCapacity ? Math.max(availableLeverage(marketCapacity, "long", 0n), availableLeverage(marketCapacity, "short", 0n)) : 0,
  };
  // The market table is denominated in USD market cap, never token mark in SOL.
  const caps=new Map(discovery.flatMap(token=>validUsdCap(token.usdCap)?[[token.mint,token.usdCap!.marketCapUsd] as const]:[]));
  const markets = marketRows.map(row => row.mint === market.mint ? {...market, price:row.price} : row).sort((a,b)=>(caps.get(b.mint??"")??-1)-(caps.get(a.mint??"")??-1));
  const marketLabel = `${market.symbol} / SOL`;
  function selectMarket(mint: string) {
    const next = markets.find(row => row.mint === mint);
    if (!next || !terminal.selectMarket(mint, !next.watchOnly && !hybridMints.includes(mint))) return;
    setSelected(mint === executionMint ? null : next);
    setInput("");
    setLeverage(1);
    navigate("trade");
  }
  const noData = terminal.reading ? "Reading Devnet…" : terminal.unregistered ? "Market not registered on Devnet" : "Devnet data unavailable";
  const health = stale && state ? "Stale snapshot" : state ? (state.active ? state.oracle.status : "Market paused") : noData;
  const lpLocked = state ? poolLocked(state) : true;
  const shareValue = state && state.lpShares !== null && state.shares > 0n ? state.lpShares * state.capital / state.shares : null;
  const ratio = state?.capital ? state.reserved * 1000n / state.capital : 0n;
  const vault = {
    market: state ? marketLabel : "Market unavailable",
    capital: state ? compactSol(state.capital, false) : "—",
    reserved: state ? compactSol(state.reserved) : "—",
    unreserved: state ? compactSol(state.capital - state.reserved) : "—",
    allocationWidth: `${formatUnits(ratio, 1)}%`,
    utilization: state?.capital ? `${formatUnits(ratio, 1)}%` : "—",
    withdrawable: shareValue === null ? "—" : compactSol(lpLocked ? 0n : shareValue),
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
        disabled: disabled || !state.walletSol || (budget !== null && (!budget.canPayOverhead || values.shortfall > budget.walletSpendable)),
        action: stale ? "Reconnecting…" : !state.walletSol || (budget !== null && (!budget.canPayOverhead || values.shortfall > budget.walletSpendable)) ? "Insufficient wallet SOL" :
          terminal.pending ? "Transaction pending" : `Open ${side === "long" ? "Long" : "Short"}`,
        notional: compactSol(values.notional), loss: compactSol(margin + values.openFee), profit: compactSol(values.reserve),
        liquidation: values.liquidation > 0n && values.liquidation <= PRICE_MAX ? marketLevelText(values.liquidation,capBasis) : "Unreachable",
        capPrice: values.capPrice > 0n && values.capPrice <= PRICE_MAX ? marketLevelText(values.capPrice,capBasis) : "Unreachable",
        fee: `${compactSol(values.openFee, false)} / ${compactSol(values.closeFee)}`,
        totalFee: compactSol(values.openFee + values.closeFee),
      };
    } catch (error) { quote.action = stale ? "Reconnecting…" : error instanceof Error ? error.message : "Quote unavailable"; }
  }
  if (state && !stale && state.active && state.oracle.status === "Active" && reserveExhausted) {
    quote.disabled = true;
    quote.action = "Capacity reserved";
  }
  const pilotOpen = (state?.pilot === true || state?.secondaryPilot === true) && !stale && state.active && state.oracle.status === "Active";
  const sourceOpen = pilotOpen || catalog.openingAllowed === true ||
    (terminal.mint === executionMint && catalog.openingAllowed === null);
  if (state && !sourceOpen) {
    quote.disabled = true;
    quote.action = "New positions temporarily unavailable";
  }
  if (!owner && !watchOnly) {
    quote.disabled = wallet.switching || terminal.busy || terminal.pending;
    quote.action = wallet.switching ? "Connecting…" : "Connect wallet";
  }
  const hybridOverlays=hybridSnapshot?.rows.filter(row=>row.kind!=="order").slice(0,8).flatMap((row,index)=>{
    const entry=BigInt(row.entry),n=BigInt(row.notional),margin=BigInt(row.margin),reserve=BigInt(row.profitCap);
    if(entry<=0n||n<=0n)return [];
    const levels=[{price:row.entry,label:"Entry #"+(index+1),color:"#00ff8d"}];
    // A paired leg can settle because of the other trader's terms. Do not
    // depict independent liquidation/target levels for that route.
    if(row.kind==="position"){
      try{
        const q=protocolQuote({margin,leverage:BigInt(row.leverage),entry,mark:entry,side:row.side,terms:HYBRID_TERMS,permissionless:false,profitReserve:reserve});
        const ko=liquidationLevel(row.side,entry,margin,n,HYBRID_TERMS.koBps,q.closeFee);
        const distance=(reserve*entry+n-1n)/n,cap=row.side==="long"?entry+distance:entry-distance;
        if(ko>0n&&ko<=PRICE_MAX)levels.push({price:String(ko),label:"Est. liquidation #"+(index+1),color:"#ff676e"});
        if(cap>0n&&cap<=PRICE_MAX)levels.push({price:String(cap),label:"Profit cap #"+(index+1),color:"#00ff8d"});
      }catch{}
    }
    return levels;
  })??[];
  const overlays = hybridMode ? hybridOverlays : !watchOnly && !stale && owner && state ? state.trades.slice(0, 8).flatMap(position => {
    const { closeFee } = protocolQuote({ ...position, leverage: BigInt(position.leverage), mark: position.entry, permissionless: false });
    const liquidation = liquidationLevel(position.side, position.entry, position.margin, position.notional, position.terms.koBps, closeFee);
    return [
      { price: position.entry.toString(), label: `Entry #${position.nonce}`, color: "#00ff8d" },
      ...(liquidation > 0n && liquidation <= PRICE_MAX ? [{ price: liquidation.toString(), label: `Liquidation #${position.nonce}`, color: "#ff676e" }] : []),
    ];
  }) : [];
  const positions = (state?.trades ?? []).map(position => {
    let pnl = "—";
    if (usableMark) pnl = compactSol(positionQuote(state!, position).pnl);
    return {
      id: String(position.nonce), market: marketLabel, side: position.side.toUpperCase(),
      size: compactSol(position.notional), entry: marketLevelText(position.entry,capBasis), pnl,
      disabled: disabled || !usableMark || !state?.walletSol || owner === state.oraclePublisher,
      reason: stale ? "Waiting for verified Devnet data" : !usableMark ? health : undefined,
      close: () => void terminal.startReview({ kind: "close", nonce: position.nonce }),
    };
  });
  const receipt = terminal.receipt && (
    <a onClick={() => { setNoticeHovered(false); setNoticeFocused(false); noticeAnimation.current?.play(); }} href={`https://explorer.solana.com/tx/${terminal.receipt}?cluster=devnet`}
      target="_blank" rel="noopener">View confirmed transaction ↗</a>
  );
  const controls = { state, disabled: disabled || hybridMode, review: terminal.startReview, receipt: terminal.receipt };
  const status = wallet.error || (!hybridMode && terminal.feedback?.text) || (terminal.pending ? "Checking the previous transaction…" : "");
  const canDismiss = !wallet.error && !terminal.pending && !terminal.busy && terminal.feedback?.tone === "success";
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [noticeHovered, setNoticeHovered] = useState(false);
  const [noticeFocused, setNoticeFocused] = useState(false);
  const noticeBar = useRef<HTMLSpanElement>(null);
  const latestActivity = terminal.activity[0];
  const currentActivity = terminal.activity.find(row => row.signature === terminal.receipt);
  const successTitle = currentActivity?.label === "Open position" ? "Position opened" :
    currentActivity?.label === "Close position" ? "Position closed" : "Transaction confirmed";
  const noticeVisible = Boolean(canDismiss && terminal.receipt && dismissed !== terminal.receipt && !terminal.reviewDialog);
  const noticeAnimation = useRef<Animation | null>(null);
  useEffect(() => {
    if (!noticeVisible || !noticeBar.current) return;
    const signature = terminal.receipt;
    const animation = noticeBar.current.animate(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration: 10_000, easing: "linear", fill: "forwards" });
    noticeAnimation.current = animation;
    animation.onfinish = () => setDismissed(signature);
    return () => { animation.onfinish = null; animation.cancel(); noticeAnimation.current = null; };
  }, [noticeVisible, terminal.receipt]);
  useEffect(() => {
    const animation = noticeAnimation.current;
    if (!animation) return;
    if (noticeHovered || noticeFocused) animation.pause(); else animation.play();
  }, [noticeVisible, terminal.receipt, noticeHovered, noticeFocused]);
  useEffect(() => { setNoticeHovered(false); setNoticeFocused(false); }, [owner, terminal.receipt]);
  // A popup/tab switch can retain DOM focus and suppress mouseleave. Resume
  // the existing countdown instead of leaving a completed receipt pinned.
  useEffect(() => {
    if (!noticeVisible) return;
    const resume = () => { setNoticeHovered(false); setNoticeFocused(false); noticeAnimation.current?.play(); };
    const visibility = () => { if (document.visibilityState === "hidden") resume(); };
    window.addEventListener("blur", resume);
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", resume); document.removeEventListener("visibilitychange", visibility); };
  }, [noticeVisible, terminal.receipt]);
  const walletLamports = terminal.walletBalance;
  const walletBalance = walletLamports === null ? null : {
    exact: compactSol(walletLamports),
    compact: compactSol(walletLamports, false),
  };
  const completed = closedPositions(terminal.activity);
  const paired = new Set(completed.flatMap(row => [row.open.signature, row.close.signature]));
  const history = terminal.activity.filter(row => !paired.has(row.signature)).map(row => (
    <li key={row.signature}>
      <div><b>{row.label}</b><time dateTime={new Date(row.confirmedAt).toISOString()}>{new Date(row.confirmedAt).toLocaleString(undefined,
        { dateStyle: "short", timeStyle: "short" })}</time></div>
      <a href={`https://explorer.solana.com/tx/${row.signature}?cluster=devnet`} target="_blank" rel="noopener">Receipt ↗</a>
    </li>
  ));

  return (
    <div className="r07 r07-live">
      <Header view={view} navigate={navigate} onWallet={() => setPicking(true)}
        wallet={{ owner, name: wallet.session?.wallet.name, busy: wallet.switching, balance: walletBalance,
          actionsDisabled: terminal.pending }} onDisconnect={() => void wallet.select(null)} />
      {status && !terminal.reviewDialog && (!canDismiss || dismissed !== terminal.receipt) && (
        <div className="transaction-notice" data-tone={wallet.error ? "error" : terminal.feedback?.tone} role="status"
          onMouseEnter={() => setNoticeHovered(true)} onMouseLeave={() => setNoticeHovered(false)}
          onFocusCapture={event => setNoticeFocused(event.target.matches(":focus-visible"))}
          onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setNoticeFocused(false); }}>
          {canDismiss ? <>
            <span className="toast-symbol" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <div className="toast-content">
              <b>{successTitle}</b>
              <span className="toast-subtitle">{status}</span>
              {receipt}
            </div>
            <button type="button" className="notice-close" aria-label="Dismiss notification" onClick={() => setDismissed(terminal.receipt)}>×</button>
            <span className="notice-countdown" aria-hidden="true"><span ref={noticeBar} /></span>
          </> : <>
            <span>{status}</span>
            {!hybridMode && terminal.retryReview && <button type="button" onClick={terminal.retryReview}>Review again</button>}
          </>}
        </div>
      )}
      <main>
        {stale && !hybridMode && <div className="connection-notice" role="region" aria-label="Devnet connection" aria-live="polite">
          <b>{state ? "Stale data · Reconnecting" : "Devnet unavailable · Reconnecting"}</b>
          {state && terminal.verifiedAt !== null && <time dateTime={new Date(terminal.verifiedAt).toISOString()}>
            Last verified {new Date(terminal.verifiedAt).toLocaleTimeString()}
          </time>}
        </div>}
        <Trade marketStats={marketStats} usdMarketCap={usdMode} active={view === "trade"} openInterest={hybridMode&&hybridSummary ? compactSol(BigInt(hybridSummary.openInterest)) : state ? compactSol(state.longOi + state.shortOi) : "—"}
          health={hybridMode ? (hybridSnapshot?.oracleStatus ?? (hybridExecution ? "Data unavailable" : "Private review")) : watchOnly ? "Watch only" : health} watchOnly={watchOnly}
          hybridMode={hybridMode} hybridTicket={hybridMode ? <HybridReviewTicket active={view==="trade"} onMarket={setHybridInventory} marketLabel={marketLabel} entryLabel={price=>marketLevelText(price,capBasis)} allowExecution={hybridExecution} key={terminal.mint} mint={terminal.mint} session={wallet.session} assertCurrent={wallet.assertCurrent} connect={() => setPicking(true)} disabled={terminal.busy || terminal.pending || wallet.switching} /> : undefined}
          picker={{ active: view === "trade", market, markets, onSelect: selectMarket, onResolve: catalog.resolve, lookup: catalog.lookup }}
          nativeChart={<NativeChart key={market.mint} referencePool={hybridExecution?nativeMarket?.pool:undefined} mint={market.mint ?? executionMint} active={view === "trade"} overlays={overlays} marks={state?.oracleMarks} markStatus={stale ? "Stale" : state?.oracle.status} />}
          chart={{ active: view === "trade", market, candles: [], depthRows: [],
            liveDepth: usableMark ? compactSol(state.oracle.depth) : "Unavailable", onRisk: () => navigate("risk") }}
          positions={{ live: { rows: positions, stale, empty: !owner ? "Connect a wallet to view positions" :
            !state ? "Positions not verified" : stale ? "No open positions at last verification" : "No open positions",
            history: completed.length || history.length ? <div className="position-history">
              {completed.length > 0 && <div className="closed-history-scroll"><table className="table closed-history">
                <thead><tr><th>Market</th><th>Side</th><th>Size</th><th>Realized PnL</th><th>ROE</th><th>Closed</th><th>Receipts</th></tr></thead>
                <tbody>{completed.map(row => <tr key={row.close.signature}>
                  <td><span className="history-caption">Market</span><b>{market.symbol}</b><span className="muted"> / SOL</span></td>
                  <td><span className="history-caption">Side</span><b data-side={row.side.toUpperCase()}>{row.side.toUpperCase()} · {row.leverage}×</b></td>
                  <td><span className="history-caption">Size</span>{compactSol(row.size)}</td>
                  <td data-pnl={row.pnl > 0n ? "positive" : row.pnl < 0n ? "negative" : "flat"}><span className="history-caption">Realized PnL</span><span className="history-value">{row.pnl > 0n ? "+" : ""}{compactSol(row.pnl)}</span></td>
                  <td data-pnl={row.pnl > 0n ? "positive" : row.pnl < 0n ? "negative" : "flat"}><span className="history-caption">ROE</span><span className="history-value">{row.roiUnits > 0n ? "+" : ""}{formatUnits(row.roiUnits, 4)}%</span></td>
                  <td><span className="history-caption">Closed</span><time dateTime={new Date(row.close.confirmedAt).toISOString()}>{new Date(row.close.confirmedAt).toLocaleString(undefined, {dateStyle: "short", timeStyle: "short"})}</time></td>
                  <td><span className="history-caption">Receipts</span><div className="history-receipts">
                    <a href={`https://explorer.solana.com/tx/${row.open.signature}?cluster=devnet`} aria-label="Open receipt" target="_blank" rel="noopener noreferrer">Open ↗</a>
                    <a href={`https://explorer.solana.com/tx/${row.close.signature}?cluster=devnet`} aria-label="Close receipt" target="_blank" rel="noopener noreferrer">Close ↗</a>
                  </div></td>
                </tr>)}</tbody>
              </table></div>}
              {completed.length > 0 && <p className="history-note">PnL after protocol fees · ROE on initial margin · network fees excluded</p>}
              {history.length > 0 && <details className="history-other" open={!completed.length || undefined}>
                <summary>Other receipts</summary><ul className="receipt-history">{history}</ul>
              </details>}
            </div> : undefined,
            latestReceipt: latestActivity ? <a className="latest-receipt" href={`https://explorer.solana.com/tx/${latestActivity.signature}?cluster=devnet`}
              target="_blank" rel="noopener noreferrer">Latest receipt ↗</a> : undefined } }}
          ticket={{
            marketCap: usdMode, side, margin: input, available: budget ? compactSol(budget.available) : "—",
            availableLabel: "Available", availableHint: "Wallet SOL and any free trading balance, after estimated account rent and maximum network fee. Opening fees apply.",
            leverage, limit, quote, onSide: setSide, onMargin: setInput, onLeverage: setLeverage,
            capacityReserved: reserveExhausted && !stale && state?.active && state.oracle.status === "Active",
            maxEnabled: !disabled && Boolean(maxRange) && sourceOpen,
            onMax: () => { if (maxRange) setInput(formatUnits(maxRange.upper / 1_000_000n, 3)); },
            onReview: () => { if (!owner) { setPicking(true); return; } if (!hybridMode && !watchOnly && sourceOpen) void terminal.startReview({ kind: "open", side, margin, leverage }); },
            session: state?.pilot ? "Devnet 100× pilot · test SOL only" : state?.secondaryPilot ? "Devnet pilot · test SOL only" : state?.session?.active && state.session.expires > state.slot ? "Active grant · wallet signing" : "Wallet signing",
            walletActions: owner ? <MarginControls key={`${terminal.mint}:${owner}`} {...controls} /> : undefined,
          }} />
        <Landing active={view === "landing"} navigate={navigate} live hybrid={hybridMints.length>0} />
        <Markets liveMarketCap active={view === "markets"} navigate={navigate} markets={markets} onTrade={selectMarket} />
        <Vaults active={view === "vaults"} navigate={navigate} example={vault} marketLabel={marketLabel}
          status={stale ? "Reconnecting" : !state ? "Unavailable" : lpLocked ? "Locked" : "Open"}
          controls={<LpControls key={`${terminal.mint}:${owner}`} {...controls} />} />
        <Protocol active={view === "risk"} navigate={navigate} />
      </main>
      <Footer navigate={navigate} />
      <PreviewDialog content={picking ? walletPicker(wallet, () => setPicking(false)) :
        !hybridMode && terminal.reviewDialog ? { ...terminal.reviewDialog, market: marketLabel, onSwitchWallet: terminal.reviewDialog.isTrade ? undefined : () => {
          terminal.closeReview();
          setPicking(true);
        } } : null} onClose={() => { setPicking(false); terminal.closeReview(); }} />
    </div>
  );
}
