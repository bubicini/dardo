"use client";

import { useEffect, useRef, useState } from "react";
import { PRICE_MAX, U64_MAX } from "@adaptive-perps/sdk/quote";
import { amount, formatUnits, sol } from "./live/admission";
import type { WalletSession } from "./live/wallet-provider";
import { createHybridReviewClient, type HybridReview, type HybridLifecycleReview, type HybridLifecycleRequest, type HybridInventory, type HybridInventoryRow, type HybridReceipt, type ExecutionClient } from "./hybrid-review-client.mjs";
import { HybridOwnerInventory, HybridLifecycleDetails } from "./hybrid-lifecycle";
import { createHybridWalletAdapter } from "./hybrid-wallet-adapter.mjs";

type Adapter = ReturnType<typeof createHybridWalletAdapter>;
type Client = ReturnType<typeof createHybridReviewClient>;
type Route = "mixed" | "pair" | "vault";
function priceUnits(raw: string) {
  if (!/^\d{1,6}(\.\d{0,18})?$/.test(raw)) return 0n;
  const [whole, fraction = ""] = raw.split(".");
  const value = BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, "0"));
  return value <= PRICE_MAX ? value : 0n;
}
const showSol = (value: string) => sol(BigInt(value));
export function HybridReviewTicket({ mint, session, assertCurrent, connect, disabled, allowExecution = false }: {
  mint: string; session: WalletSession | null; assertCurrent: (s: WalletSession) => void;
  connect: () => void; disabled: boolean; allowExecution?: boolean;
}) {
  const current = useRef<{ adapter: Adapter; client: Client; execution?: ExecutionClient } | null>(null);
  const assert = useRef(assertCurrent); assert.current = assertCurrent;
  const [side, setSide] = useState<"long" | "short">("long");
  const [marginInput, setMargin] = useState("");
  const [leverage, setLeverage] = useState(1);
  const [limitInput, setLimit] = useState("");
  const [route, setRoute] = useState<Route>("mixed");
  const [vaultBps, setVaultBps] = useState("2000");
  const [minimumCap, setMinimumCap] = useState("0");
  const [minimumMatched, setMinimumMatched] = useState("0");
  const [sessionExpiry, setSessionExpiry] = useState(0);
  const [review, setReview] = useState<HybridReview | null>(null);
  const [lifecycleReview, setLifecycleReview] = useState<HybridLifecycleReview | null>(null);
  const [inventory, setInventory] = useState<HybridInventory | null>(null);
  const [target, setTarget] = useState<HybridInventoryRow | null>(null);
  const [minimumPayout, setMinimumPayout] = useState("");
  const [makerCap, setMakerCap] = useState("");
  const [initialConsent, setInitialConsent] = useState(false);
  const [makerConsent, setMakerConsent] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [coClose, setCoClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [clock, setClock] = useState(0);
  const [receipt, setReceipt] = useState<HybridReceipt | null>(null);
  const [receiptChecked, setReceiptChecked] = useState(false);
  const [executionConsent, setExecutionConsent] = useState(false);

  useEffect(() => {
    setReview(null); setLifecycleReview(null); setInventory(null); setTarget(null); setMinimumPayout(""); setInitialConsent(false); setMakerConsent(false); setAccepted(false); setCoClose(false); setSessionExpiry(0); setBusy(false); setStatus("");
    setReceipt(null); setReceiptChecked(false); setExecutionConsent(false);
    if (!session) return;
    const adapter = createHybridWalletAdapter({ session, assertCurrent: s => assert.current(s), origin: window.location.origin, allowExecution });
    const connectedOwner = () => { try { assert.current(session); return session.owner; } catch { return null; } };
    const execution = allowExecution ? createHybridReviewClient({ connectedOwner, allowExecution: true }) : undefined;
    const client = execution ?? createHybridReviewClient({ connectedOwner });
    const instance = { adapter, client, execution };
    current.current = instance;
    return () => {
      current.current = null; client.clear(); adapter.invalidate();
      // Best-effort server revocation; the five-minute server TTL still applies.
      void fetch("/api/hybrid/auth/logout", { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
    };
  }, [session, mint, allowExecution]);
  useEffect(() => {
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const authenticated = sessionExpiry > clock && sessionExpiry > 0;
  const activeReview = lifecycleReview ?? review;
  const unresolved = allowExecution && (!receiptChecked || Boolean(receipt && !receipt.state.startsWith("FINALIZED_")));
  const expired = Boolean(activeReview && (activeReview.expiresAt <= clock || !authenticated));
  const requiresCoClose = lifecycleReview?.review.coClose === true || Boolean(review?.review.legs.some(l=>l.coClose));
  const margin = amount(marginInput, "sol"), limitPrice = priceUnits(limitInput);
  const notional = margin * BigInt(leverage);
  const bps = /^\d{1,5}$/.test(vaultBps) ? BigInt(vaultBps) : 0n;
  const minCap = amount(minimumCap, "sol"), minMatched = amount(minimumMatched, "sol");
  const validDecimal = (v: string, parsed: bigint) => /^\d{1,20}(\.\d{0,9})?$/.test(v) && (parsed > 0n || /^0+(\.0*)?$/.test(v));
  const valid = margin >= 10_000_000n && notional <= U64_MAX && limitPrice > 0n &&
    (route === "pair" || (bps >= 1n && bps <= 10_000n)) && validDecimal(minimumCap, minCap) &&
    validDecimal(minimumMatched, minMatched) && minMatched <= notional && (route !== "vault" || minMatched === 0n);
  const payout = amount(minimumPayout, "sol"), cap = amount(makerCap, "sol");
  const makerValid = margin >= 10_000_000n && notional <= U64_MAX && limitPrice > 0n && cap > 0n && cap <= margin && makerConsent;
  function clearReview() {
    current.current?.client.clear(); setReview(null); setLifecycleReview(null); setAccepted(false); setCoClose(false); setExecutionConsent(false); setStatus("");
  }
  async function run(action: "auth" | "prepare" | "sign" | "logout" | "inventory" | "lifecycle" | "receipt", request?: HybridLifecycleRequest) {
    const instance = current.current;
    if (!instance || busy || disabled || !session) return;
    setBusy(true); setStatus("");
    const live = () => current.current === instance;
    try {
      if (action === "auth") {
        clearReview(); setInventory(null); setTarget(null); const result = await instance.adapter.authenticate();
        if (live()) setSessionExpiry(result.expiresAt);
        if (instance.execution) { const row = await instance.execution.receipt(); if(live()){setReceipt(row);setReceiptChecked(true);} }
      } else if (action === "receipt") {
        if (!authenticated || !instance.execution) return;
        const row = await instance.execution.receipt();
        if(live()){setReceipt(row);setReceiptChecked(true);if(row?.state.startsWith("FINALIZED_")){setInventory(null);setTarget(null);}}
      } else if (action === "prepare") {
        if (!authenticated || !valid || unresolved) return;
        clearReview();
        const prepare = instance.execution?.prepareExecution ?? instance.client.prepare;
        const result = await prepare({
          owner: session.owner, mint, side, margin: String(margin), leverage, limitPrice: String(limitPrice),
          allowPair: route !== "vault", allowVault: route !== "pair", vaultProfitBps: String(route === "pair" ? 0n : bps),
          minProfitCap: String(minCap), minMatchedNotional: String(minMatched),
          maxTotalOpenFee: String((notional * 6n + 9999n) / 10000n + 3n),
        });
        if (live()) setReview(result);
      } else if (action === "inventory") {
        if (!authenticated) return;
        clearReview(); setInventory(null); setTarget(null);
        const result = await instance.client.inventory({ owner:session.owner, mint });
        if (live()) setInventory(result);
      } else if (action === "lifecycle") {
        if (!authenticated || !request || unresolved) return;
        clearReview();
        const result = await (instance.execution?.prepareExecution ?? instance.client.prepare)(request);
        if (live()) setLifecycleReview(result);
      } else if (action === "sign") {
        if (!activeReview || expired || !accepted || (requiresCoClose && !coClose) || unresolved || (allowExecution && !executionConsent)) return;
        const input = { review:activeReview, acceptedDigest: activeReview.digest, acceptCoClose: coClose, signWire: instance.adapter.signWire };
        if(instance.execution){
          const result=await instance.execution.signAndSubmit({...input,acceptExecution:true});
          if(live()){clearReview();setReceipt(result.receipt);setReceiptChecked(true);setInventory(null);setTarget(null);setStatus("Submission recorded. Check finalization before another trade.");}
        }else{
          const result=await instance.client.signAndValidate(input);
          if (live()) { clearReview(); setStatus("Signed simulation passed · " + result.unitsConsumed + " compute units. No transaction submitted."); }
        }
      } else {
        clearReview(); setInventory(null); setTarget(null); setSessionExpiry(0); setReceiptChecked(false); setReceipt(null); await instance.adapter.logout();
      }
    } catch {
      if (live()) { clearReview(); if(instance.execution?.pendingReview() || (allowExecution && action==="receipt")){setReceiptChecked(false);setStatus("Submission status unresolved. Check receipt before continuing; do not resend.");}else setStatus("Private review unavailable. Check the wallet, deployment and market eligibility, then review again."); }
    } finally { if (live()) setBusy(false); }
  }
  const frozen = busy || disabled;
  const tradeFrozen = frozen || unresolved;
  function choose(row: HybridInventoryRow) { clearReview(); setTarget(row); setMinimumPayout(""); setInitialConsent(false); }
  function reviewTarget() {
    if (!session || !target) return;
    const base={owner:session.owner,mint,address:target.address};
    if (target.kind==="order") void run("lifecycle",{...base,action:"cancel-order"});
    else if (validDecimal(minimumPayout,payout)) {
      if(target.kind==="pair"){if(initialConsent)void run("lifecycle",{...base,action:"close-pair",minPayout:String(payout),acceptCoClose:true});}
      else void run("lifecycle",{...base,action:"close-position",minPayout:String(payout)});
    }
  }
  function reviewMaker(){
    if(!session||!makerValid)return;
    setTarget(null);
    void run("lifecycle",{action:"place-order",owner:session.owner,mint,side,makerMargin:String(margin),makerLeverage:leverage,takerMargin:String(margin),takerLeverage:leverage,makerCap:String(cap),takerCap:String(cap),limitPrice:String(limitPrice),validForSlots:64,maxOpenFee:String((notional*6n+9999n)/10000n),acceptCoClose:true});
  }
  return (
    <aside className="panel ticket hybrid-ticket" aria-label="Private hybrid review">
      <div className="ticket-head"><h2>Trade</h2><span className="muted tiny">Hybrid · private Devnet</span></div>
      <p className="detail-note">{allowExecution?"Private Devnet execution. Each transaction requires your explicit consent and wallet signature. Use test SOL only.":"Simulation only. No positions are opened here. Use test SOL only."}</p>
      {!session ? <button className="primary" type="button" disabled={disabled} onClick={connect}>Connect wallet</button> : <>
        <div className="row between tiny"><span className="muted">{authenticated ? "Private session verified" : "Wallet verification required"}</span>
          {authenticated && <button type="button" disabled={frozen} onClick={() => void run("logout")}>Sign out</button>}</div>
        {!authenticated ? <button className="primary" type="button" disabled={frozen} onClick={() => void run("auth")}>Verify wallet</button> : <>
          {allowExecution && <div className="quote" aria-label="Submission receipt"><div className="row between"><b>Transaction status</b><button type="button" disabled={frozen} onClick={()=>void run("receipt")}>Check receipt</button></div><p role="status">{receipt?receipt.state.replaceAll("_"," "):receiptChecked?"No pending submission":"Receipt check required"}</p>{receipt&&<a href={"https://explorer.solana.com/tx/"+receipt.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View Devnet transaction</a>}{unresolved&&<p className="detail-note">Do not resend until the receipt is resolved.</p>}</div>}
          <div className="seg">
            <button type="button" aria-pressed={side === "long"} disabled={frozen} onClick={() => {clearReview();setSide("long");}}>Long</button>
            <button type="button" className="short" aria-pressed={side === "short"} disabled={frozen} onClick={() => {clearReview();setSide("short");}}>Short</button>
          </div>
          <label className="field">Amount · SOL<input aria-label="Hybrid margin in SOL" inputMode="decimal" placeholder="0.00" value={marginInput} disabled={frozen} onChange={e => {clearReview();setMargin(e.target.value);}} /></label>
          <div className="row between lev-head"><label htmlFor="hybrid-leverage">Requested leverage</label><b className="green">{leverage}×</b></div>
          <input className="slider" id="hybrid-leverage" type="range" min={1} max={100} value={leverage} disabled={frozen} onChange={e => {clearReview();setLeverage(e.target.valueAsNumber);}} />
          <p className="detail-note">Eligibility and liquidity verified by the gateway; 100× is not guaranteed.</p>
          <label className="field">{side === "long" ? "Maximum entry" : "Minimum entry"} · SOL/token<input inputMode="decimal" value={limitInput} placeholder="0.000…" disabled={frozen} onChange={e => {clearReview();setLimit(e.target.value);}} /></label>
          <label className="field">Liquidity route<select value={route} disabled={frozen} onChange={e => {clearReview();setRoute(e.target.value as Route);}}>
            <option value="mixed">Matched + Master Vault</option><option value="pair">Matched only</option><option value="vault">Master Vault only</option>
          </select></label>
          {route !== "pair" && <label className="field">Vault gross cap · basis points of notional<input inputMode="numeric" value={vaultBps} disabled={frozen} onChange={e => {clearReview();setVaultBps(e.target.value);}} /></label>}
          <details><summary>Route limits</summary><label className="field">Minimum gross profit cap · SOL<input value={minimumCap} inputMode="decimal" disabled={frozen} onChange={e => {clearReview();setMinimumCap(e.target.value);}} /></label>
            {route !== "vault" && <label className="field">Minimum matched notional · SOL<input value={minimumMatched} inputMode="decimal" disabled={frozen} onChange={e => {clearReview();setMinimumMatched(e.target.value);}} /></label>}</details>
          <button className={review ? "" : "primary"} type="button" disabled={tradeFrozen || !valid} onClick={() => void run("prepare")}>{busy ? "Working…" : "Review route"}</button>
          <details className="hybrid-inventory"><summary>Place maker order</summary>
            <p className="detail-note">Uses the side, margin, leverage and limit above. Counterparty margin and leverage are equal to yours; no matching is guaranteed. Valid for 64 slots.</p>
            <label className="field">Gross cap per leg · SOL<input inputMode="decimal" value={makerCap} disabled={frozen} onChange={e=>{clearReview();setMakerCap(e.target.value);}} /></label>
            <label className="hybrid-consent"><input type="checkbox" checked={makerConsent} disabled={frozen} onChange={e=>{clearReview();setMakerConsent(e.target.checked);}}/>I accept atomic co-close when matched.</label>
            <button type="button" disabled={tradeFrozen||!makerValid} onClick={reviewMaker}>Review maker order</button>
          </details>
          <HybridOwnerInventory inventory={inventory} disabled={frozen} refresh={()=>void run("inventory")} choose={choose}/>
          {target&&<div className="quote hybrid-reviewed" aria-label="Selected lifecycle action">
            <div className="row between"><b>{target.kind==="order"?"Cancel maker order":target.kind==="pair"?"Close matched pair":"Close position"}</b><button type="button" disabled={frozen} onClick={()=>{clearReview();setTarget(null);}}>Clear</button></div>
            <p className="detail-note">{target.side.toUpperCase()} · {target.leverage}× · {showSol(target.notional)}</p>
            {target.kind!=="order"&&<label className="field">Minimum payout · SOL<input inputMode="decimal" placeholder="Enter minimum (0 allowed)" value={minimumPayout} disabled={frozen} onChange={e=>{clearReview();setMinimumPayout(e.target.value);}}/></label>}
            {target.kind==="pair"&&<label className="hybrid-consent"><input type="checkbox" checked={initialConsent} disabled={frozen} onChange={e=>{clearReview();setInitialConsent(e.target.checked);}}/>I understand this closes both legs.</label>}
            <button type="button" disabled={tradeFrozen||(target.kind!=="order"&&!validDecimal(minimumPayout,payout))||(target.kind==="pair"&&!initialConsent)} onClick={reviewTarget}>Review selected action</button>
          </div>}
          {lifecycleReview&&<div className="quote hybrid-reviewed" aria-label="Exact lifecycle review">
            <span className="muted tiny">{expired?"Expired":Math.max(0,Math.ceil((lifecycleReview.expiresAt-clock)/1000))+"s"}</span>
            <HybridLifecycleDetails review={lifecycleReview}/>
            <label className="hybrid-consent"><input type="checkbox" checked={accepted} disabled={frozen||expired} onChange={e=>setAccepted(e.target.checked)}/>I accept these exact reviewed terms.</label>
            {requiresCoClose&&<label className="hybrid-consent"><input type="checkbox" checked={coClose} disabled={frozen||expired} onChange={e=>setCoClose(e.target.checked)}/>I explicitly accept atomic co-close of both legs.</label>}
            {allowExecution&&<label className="hybrid-consent"><input type="checkbox" checked={executionConsent} disabled={tradeFrozen||expired} onChange={e=>setExecutionConsent(e.target.checked)}/>Submit this signed transaction on Devnet.</label>}
            <button className="primary" type="button" disabled={tradeFrozen||expired||!accepted||(requiresCoClose&&!coClose)||(allowExecution&&!executionConsent)} onClick={()=>void run("sign")}>{allowExecution?"Sign & submit":"Sign & simulate"}</button>
          </div>}
          {review && <div className="quote hybrid-reviewed" aria-label="Exact reviewed route">
            <div className="row between"><b>Reviewed route</b><span className="muted tiny">{expired ? "Expired" : Math.max(0,Math.ceil((review.expiresAt-clock)/1000))+"s"}</span></div>
            <div className="row between"><span>Indicative mark</span><b>{formatUnits(BigInt(review.quoteMark),18)} SOL</b></div>
            <div className="row between"><span>Matched / vault size</span><b>{showSol(review.review.matchedNotional)} / {showSol(review.review.vaultNotional)}</b></div>
            {review.review.legs.map((leg,i) => <div className="hybrid-leg" key={leg.address}>
              <b>{i+1}. {leg.kind === "pair" ? "Matched · atomic co-close" : "Master Vault · independent"}</b>
              <div className="row between"><span>Margin / size</span><b>{showSol(leg.margin)} / {showSol(leg.notional)}</b></div>
              <div className="row between"><span>Gross profit cap</span><b className="green">{showSol(leg.profitCap)}</b></div>
              <div className="row between"><span>Open fee</span><b>{showSol(leg.openingFee)}</b></div>
              {leg.kind === "pair" && <details><summary>Counterparty terms</summary><p className="mono">{leg.maker}</p><p>Margin {showSol(leg.makerMargin!)} · {leg.makerLeverage}× · cap {showSol(leg.makerCap!)}</p></details>}
            </div>)}
            <div className="row between"><span>Maximum loss + open fees¹</span><b className="red">{sol(BigInt(review.review.margin)+BigInt(review.review.openingFees))}</b></div>
            <div className="row between"><span>Gross profit cap</span><b className="green">{showSol(review.review.profitCap)}</b></div>
            <div className="row between"><span>Account rent</span><b>{showSol(review.review.rent)}</b></div>
            <div className="row between"><span>Network fee / max</span><b>{showSol(review.networkFee)} / {showSol(review.review.networkFeeBudget)}</b></div>
            <div className="row between"><span>Maximum wallet debit</span><b>{showSol(review.review.maxWalletDebit)}</b></div>
            <p className="detail-note">¹ Excludes network fees and rent. Gross cap is not guaranteed; close fees apply. {allowExecution?"The signed transaction will be submitted once after revalidation.":"Signed packets may be broadcastable; Dardo will only simulate this one."}</p>
            <label className="hybrid-consent"><input type="checkbox" checked={accepted} disabled={frozen || expired} onChange={e=>setAccepted(e.target.checked)} />I accept these exact reviewed terms.</label>
            {review.review.legs.some(l=>l.coClose)&&<label className="hybrid-consent"><input type="checkbox" checked={coClose} disabled={frozen || expired} onChange={e=>setCoClose(e.target.checked)} />Either matched trader may close both legs together; KO/CAP also closes both.</label>}
            {allowExecution&&<label className="hybrid-consent"><input type="checkbox" checked={executionConsent} disabled={tradeFrozen||expired} onChange={e=>setExecutionConsent(e.target.checked)}/>Submit this signed transaction on Devnet.</label>}
            <button className="primary" type="button" disabled={tradeFrozen||expired||!accepted||(requiresCoClose&&!coClose)||(allowExecution&&!executionConsent)} onClick={()=>void run("sign")}>{allowExecution?"Sign & submit":"Sign & simulate"}</button>
          </div>}
        </>}
      </>}
      {status && <p className="detail-note" role="status">{status}</p>}
    </aside>
  );
}
