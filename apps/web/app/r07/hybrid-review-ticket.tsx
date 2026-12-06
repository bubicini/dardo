"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { hybridAutoTerms } from "./hybrid-auto-terms.mjs";
import { PRICE_MAX, U64_MAX } from "@adaptive-perps/sdk/quote";
import { amount, formatUnits, sol } from "./live/admission";
import type { WalletSession } from "./live/wallet-provider";
import { createHybridReviewClient, type HybridReview, type HybridLifecycleReview, type HybridLifecycleRequest, type HybridInventory, type HybridInventoryRow, type HybridReceipt, type ExecutionClient } from "./hybrid-review-client.mjs";
import { HybridLifecycleDetails } from "./hybrid-lifecycle";
import { Positions } from "./components/trade/positions";
import { quote as protocolQuote } from "@adaptive-perps/sdk/quote";
import { HYBRID_TERMS } from "@adaptive-perps/sdk/hybrid-math";
import { createHybridWalletAdapter } from "./hybrid-wallet-adapter.mjs";

type Adapter = ReturnType<typeof createHybridWalletAdapter>;
type Client = ReturnType<typeof createHybridReviewClient>;
const showSol = (value: string) => sol(BigInt(value));
export function HybridReviewTicket({ mint, session, assertCurrent, connect, disabled, allowExecution = false, active=true, onMarket, marketLabel="TROLL / SOL", entryLabel }: {
  mint: string; session: WalletSession | null; assertCurrent: (s: WalletSession) => void;
  connect: () => void; disabled: boolean; allowExecution?: boolean; active?:boolean; onMarket?:(market:HybridInventory|null)=>void; marketLabel?:string; entryLabel?:(price:bigint)=>string;
}) {
  const current = useRef<{ adapter: Adapter; client: Client; execution?: ExecutionClient } | null>(null);
  const assert = useRef(assertCurrent); assert.current = assertCurrent;
  const [side, setSide] = useState<"long" | "short">("long");
  const [marginInput, setMargin] = useState("");
  const [leverage, setLeverage] = useState(1);
  const [inventoryHost,setInventoryHost]=useState<HTMLElement|null>(null);
  const [makerOpen,setMakerOpen]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const onMarketRef=useRef(onMarket);onMarketRef.current=onMarket;
  const [sessionExpiry, setSessionExpiry] = useState(0);
  const [review, setReview] = useState<HybridReview | null>(null);
  const [lifecycleReview, setLifecycleReview] = useState<HybridLifecycleReview | null>(null);
  const [inventory, setInventory] = useState<HybridInventory | null>(null);
  const [inventoryAt,setInventoryAt]=useState(0);
  const inventoryLatest=useRef<HybridInventory|null>(null),inventoryAtRef=useRef(0);
  const receiptPoll=useRef(false),actionInFlight=useRef(false);
  function acceptInventory(value:HybridInventory){
    const previous=inventoryLatest.current;
    if(previous&&previous.owner===value.owner&&previous.mint===value.mint&&value.context<previous.context)return;
    inventoryLatest.current=value;inventoryAtRef.current=Date.now();setInventory(value);setInventoryAt(inventoryAtRef.current);
  }
  useEffect(()=>{setInventoryHost(document.getElementById("hybrid-positions-host"));},[active]);
  const [target, setTarget] = useState<HybridInventoryRow | null>(null);
  const [minimumPayout, setMinimumPayout] = useState("");
  const [makerCap, setMakerCap] = useState("");
  const [initialConsent, setInitialConsent] = useState(false);
  const [makerConsent, setMakerConsent] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [coClose, setCoClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authPhase,setAuthPhase]=useState<"idle"|"verify"|"inventory">("idle");
  const [status, setStatus] = useState("");
  const [notice,setNotice]=useState<{text:string;error:boolean;signature?:string}|null>(null);
  const notifiedReceipt=useRef<string|null>(null);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(null),10000);return()=>clearTimeout(t);},[notice]);
  const [clock, setClock] = useState(0);
  const [receipt, setReceipt] = useState<HybridReceipt | null>(null);
  const [receiptHistory,setReceiptHistory]=useState<HybridReceipt[]>([]);
  const historyKey=session?"dardo:hybrid:receipts:v1:"+session.owner+":"+mint:null;
  const historyScope=useRef<string|null>(null);
  useEffect(()=>{
    historyScope.current=historyKey;
    setReceiptHistory([]);
    if(!historyKey||!session)return;
    try{
      const saved=JSON.parse(localStorage.getItem(historyKey)??"[]");
      if(Array.isArray(saved))setReceiptHistory(saved.filter((r:HybridReceipt)=>r?.owner===session.owner&&r.mint===mint&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(r.signature)&&["FINALIZED_OK","FINALIZED_ERR"].includes(r.state)).slice(0,50));
    }catch{}
  },[historyKey]);
  useEffect(()=>{
    if(!historyKey||historyScope.current!==historyKey||!session||receipt?.owner!==session.owner||receipt.mint!==mint||!receipt.state.startsWith("FINALIZED_"))return;
    setReceiptHistory(previous=>{
      const next=[receipt,...previous.filter(r=>r.signature!==receipt.signature)].slice(0,50);
      try{localStorage.setItem(historyKey,JSON.stringify(next));}catch{}
      return next;
    });
  },[historyKey,receipt,session,mint]);
  const [receiptChecked, setReceiptChecked] = useState(false);
  const [executionConsent, setExecutionConsent] = useState(false);
  useEffect(()=>{if(!receipt||!receipt.state.startsWith("FINALIZED_")||notifiedReceipt.current===receipt.signature)return;notifiedReceipt.current=receipt.signature;setNotice({text:receipt.state==="FINALIZED_OK"?"Transaction confirmed":"Transaction failed",error:receipt.state==="FINALIZED_ERR",signature:receipt.signature});},[receipt]);

  useEffect(() => {
    inventoryLatest.current=null;inventoryAtRef.current=0;setInventoryAt(0);
    setReview(null); setLifecycleReview(null); setInventory(null); setMakerOpen(false); setTarget(null); setMinimumPayout(""); setInitialConsent(false); setMakerConsent(false); setAccepted(false); setCoClose(false); setSessionExpiry(0); setBusy(false); setStatus("");
    setReceipt(null); setReceiptChecked(false); setExecutionConsent(false);
    if (!session) return;
    const adapter = createHybridWalletAdapter({ session, assertCurrent: s => assert.current(s), origin: window.location.origin, allowExecution, resumeSession:true });
    const connectedOwner = () => { try { assert.current(session); return session.owner; } catch { return null; } };
    const execution = allowExecution ? createHybridReviewClient({ connectedOwner, allowExecution: true }) : undefined;
    const client = execution ?? createHybridReviewClient({ connectedOwner });
    const instance = { adapter, client, execution };
    current.current = instance;
    setBusy(true);setAuthPhase("verify");
    void (async()=>{
      if(current.current!==instance)return;
      try{
        const result=await adapter.authenticate();if(current.current!==instance)return;setSessionExpiry(result.expiresAt);setAuthPhase("inventory");
        if(execution){const row=await execution.receipt();if(current.current!==instance)return;setReceipt(row);setReceiptChecked(true);}
        try{const inv=await client.inventory({owner:session.owner,mint});if(current.current===instance)acceptInventory(inv);}catch{if(current.current===instance)setStatus("Market data unavailable · Refresh market");}
      }catch{if(current.current===instance)setStatus("Wallet verification or account sync did not complete. Check the wallet extension, then retry.");}
      finally{if(current.current===instance){setBusy(false);setAuthPhase("idle");}}
    })();
    return () => {
      current.current = null; client.clear(); adapter.invalidate();
      // Market selection destroys only the market review, not the owner cookie.
    };
  }, [session, mint, allowExecution]);
  useEffect(() => {
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const authenticated = sessionExpiry > clock && sessionExpiry > 0;
  const freshInventory=authenticated&&inventoryAt>0&&clock-inventoryAt<35000?inventory:null;
  useEffect(()=>{onMarketRef.current?.(freshInventory);},[freshInventory]);
  const activeReview = lifecycleReview ?? review;
  const unresolved = allowExecution && (!receiptChecked || Boolean(receipt && !receipt.state.startsWith("FINALIZED_")));
  const expired = Boolean(activeReview && (activeReview.expiresAt <= clock || !authenticated));
  const requiresCoClose = lifecycleReview?.review.coClose === true || Boolean(review?.review.legs.some(l=>l.coClose));
  const margin=amount(marginInput,"sol"),market=freshInventory?.market,terms=market?hybridAutoTerms(margin,leverage,side,market):null;
  const notional=margin*BigInt(leverage),limitPrice=terms?.limit??0n,riskCap=market?.riskCap??0;
  const modalOpen=Boolean(activeReview||target||makerOpen);
  useEffect(()=>{const d=dialog.current;if(modalOpen&&active&&d&&!d.open)d.showModal();else if(d?.open&&(!modalOpen||!active))d.close();},[modalOpen,active]);
  // Poll only the authenticated active owner; no signing or submission.
  useEffect(()=>{
    if(!active||!authenticated||!session||busy||modalOpen||disabled)return;
    const instance=current.current;if(!instance)return;
    let cancelled=false,inFlight=false;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const live=()=>!cancelled&&current.current===instance;
    async function poll(force=false){
      if(!live()||inFlight||actionInFlight.current||document.hidden)return;
      clearTimeout(timer);
      if(!force&&!unresolved&&Date.now()-inventoryAtRef.current<15000){
        timer=setTimeout(()=>void poll(),Math.max(1000,15000-(Date.now()-inventoryAtRef.current)));return;
      }
      inFlight=true;
      try{
        if(unresolved&&instance!.execution&&!receiptPoll.current){
          receiptPoll.current=true;
          try{const row=await instance!.execution.receipt();if(live()){setReceipt(row);setReceiptChecked(true);}}
          catch{/* retain unresolved state; never resend */}
          finally{receiptPoll.current=false;}
        }
        if(!live()||actionInFlight.current)return;
        const next=await instance!.client.readInventory({owner:session!.owner,mint});
        if(live()&&!actionInFlight.current)acceptInventory(next);
      }catch{/* retain last verified snapshot until its existing TTL expires */}
      finally{inFlight=false;if(live())timer=setTimeout(()=>void poll(),15000);}
    }
    const wake=()=>{if(!document.hidden)void poll(true);};
    void poll();window.addEventListener("focus",wake);document.addEventListener("visibilitychange",wake);
    return()=>{cancelled=true;clearTimeout(timer);window.removeEventListener("focus",wake);document.removeEventListener("visibilitychange",wake);};
  },[active,authenticated,session,mint,busy,modalOpen,disabled,unresolved]);
  const validDecimal = (v: string, parsed: bigint) => /^\d{1,20}(\.\d{0,9})?$/.test(v) && (parsed > 0n || /^0+(\.0*)?$/.test(v));
  const valid=Boolean(market&&terms&&margin>=10000000n&&notional<=U64_MAX&&notional<=BigInt(market.maxNotional)&&leverage<=riskCap&&terms.limit>0n&&terms.limit<=PRICE_MAX&&(terms.absolute||terms.bps>0n)&&terms.cap>0n);
  const payout = amount(minimumPayout, "sol"), cap = amount(makerCap, "sol");
  const makerValid = valid&&cap>0n&&cap<=margin&&makerConsent;
  function clearReview() {
    current.current?.client.clear(); setReview(null); setLifecycleReview(null); setAccepted(false); setCoClose(false); setExecutionConsent(false); setStatus("");
  }
  async function run(action: "auth" | "prepare" | "sign" | "logout" | "inventory" | "lifecycle" | "receipt", request?: HybridLifecycleRequest) {
    const instance = current.current;
    if (!instance || busy || actionInFlight.current || receiptPoll.current || disabled || !session) return;
    actionInFlight.current=true;setBusy(true); setStatus("");
    const live = () => current.current === instance;
    try {
      if (action === "auth") {
        clearReview(); setInventory(null); setTarget(null); const result = await instance.adapter.authenticate();
        if (live()) setSessionExpiry(result.expiresAt);
        if (instance.execution) { const row = await instance.execution.receipt(); if(live()){setReceipt(row);setReceiptChecked(true);} }
        const inv=await instance.client.inventory({owner:session.owner,mint});if(live())acceptInventory(inv);
      } else if (action === "receipt") {
        if (!authenticated || !instance.execution) return;
        const row = await instance.execution.receipt();
        if(live()){setReceipt(row);setReceiptChecked(true);if(row?.state.startsWith("FINALIZED_")){setTarget(null);const inv=await instance.client.inventory({owner:session.owner,mint});if(live())acceptInventory(inv);}}
      } else if (action === "prepare") {
        if (!authenticated || !valid || unresolved) return;
        clearReview();
        const prepare = instance.execution?.prepareExecution ?? instance.client.prepare;
        // Use the displayed limit/reserve rather than silently rebasing the user price protection.
        // Gateway independently reads fresh accounts and enforces all admission rules.
        const quote=terms!;if((!quote.absolute&&quote.bps<=0n)||quote.cap<=0n||quote.limit<=0n||quote.limit>PRICE_MAX)throw Error("Capacity unavailable");
        const result = await prepare({
          owner:session.owner,mint,side,margin:String(margin),leverage,limitPrice:String(quote.limit),
          allowPair:!quote.absolute,allowVault:true,...(quote.absolute?{vaultProfitReserve:String(quote.cap)}:{vaultProfitBps:String(quote.bps)}),minProfitCap:quote.absolute?String(quote.cap):"0",minMatchedNotional:"0",
          maxTotalOpenFee: String((notional * 6n + 9999n) / 10000n + 3n),
        });
        if(!live())return;
        if(instance.execution&&quote.absolute&&result.review.legs.length===1&&result.review.legs[0].kind==="vault"&&!result.review.legs[0].coClose){
          setStatus("Approve in your wallet · maximum debit "+showSol(result.review.maxWalletDebit)+". Includes rent and network fee.");
          const sent=await instance.execution.signAndSubmit({review:result,acceptedDigest:result.digest,acceptCoClose:false,acceptExecution:true,signWire:instance.adapter.signWire});
          if(live()){setReceipt(sent.receipt);setReceiptChecked(true);inventoryAtRef.current=0;setInventoryAt(0);setStatus(sent.receipt.state==="PENDING_UNKNOWN"?"Submission status uncertain · checking receipt.":"Checking transaction confirmation…");setNotice({text:sent.receipt.state==="PENDING_UNKNOWN"?"Submission uncertain · checking receipt":"Checking transaction confirmation…",error:sent.receipt.state==="PENDING_UNKNOWN",signature:sent.receipt.signature});}
        }else setReview(result);
      } else if (action === "inventory") {
        if (!authenticated) return;
        clearReview(); setTarget(null);
        const result = await instance.client.inventory({ owner:session.owner, mint });
        if (live()) acceptInventory(result);
      } else if (action === "lifecycle") {
        if (!authenticated || !request || unresolved) return;
        clearReview();
        const result = await (instance.execution?.prepareExecution ?? instance.client.prepare)(request);
        if(!live())return;
        if(instance.execution&&request.action==="close-position"&&result.review.action==="close-position"&&!result.review.coClose){
          setTarget(null);setStatus("Approve close in your wallet · minimum payout "+showSol(request.minPayout)+".");
          const sent=await instance.execution.signAndSubmit({review:result,acceptedDigest:result.digest,acceptCoClose:false,acceptExecution:true,signWire:instance.adapter.signWire});
          if(live()){setReceipt(sent.receipt);setReceiptChecked(true);inventoryAtRef.current=0;setInventoryAt(0);setNotice({text:sent.receipt.state==="PENDING_UNKNOWN"?"Submission uncertain · checking receipt":"Checking close confirmation…",error:sent.receipt.state==="PENDING_UNKNOWN",signature:sent.receipt.signature});}
        }else {setMakerOpen(false);setTarget(null);setLifecycleReview(result);}
      } else if (action === "sign") {
        if (!activeReview || expired || !accepted || (requiresCoClose && !coClose) || unresolved || (allowExecution && !executionConsent)) return;
        const input = { review:activeReview, acceptedDigest: activeReview.digest, acceptCoClose: coClose, signWire: instance.adapter.signWire };
        if(instance.execution){
          const result=await instance.execution.signAndSubmit({...input,acceptExecution:true});
          if(live()){clearReview();setReceipt(result.receipt);setReceiptChecked(true);inventoryAtRef.current=0;setInventoryAt(0);setTarget(null);setStatus("Submission recorded. Waiting for finalization.");}
        }else{
          const result=await instance.client.signAndValidate(input);
          if (live()) { clearReview(); setStatus("Signed simulation passed · " + result.unitsConsumed + " compute units. No transaction submitted."); }
        }
      } else {
        clearReview(); setInventory(null); setTarget(null); setSessionExpiry(0); setReceiptChecked(false); setReceipt(null); await instance.adapter.logout();
      }
    } catch (error) {
      if (live()) { clearReview(); if(instance.execution?.pendingReview() || (allowExecution && action==="receipt")){setReceiptChecked(false);setStatus("Submission status unresolved. Check receipt before continuing; do not resend.");setNotice({text:"Checking previous transaction · do not resend",error:true});}else if(action==="prepare"||action==="lifecycle"){inventoryAtRef.current=0;setInventoryAt(0);const message=error instanceof Error&&error.message==="Market or review changed. No transaction sent."?error.message:"Trade not sent · market or wallet review unavailable.";setStatus(message);setNotice({text:message,error:true});}else setStatus("Private review unavailable. Check the wallet, deployment and market eligibility, then review again."); }
    } finally { actionInFlight.current=false;if (live()) setBusy(false); }
  }
  const frozen = busy || disabled;
  const usableMark=Boolean(freshInventory?.market&&["Active","Reduce only"].includes(freshInventory.oracleStatus));
  const positionRows=(inventory?.rows??[]).filter(row=>row.kind!=="order").map(row=>{
    let pnl="—";if(usableMark&&row.kind==="position"&&freshInventory?.market){try{pnl=sol(protocolQuote({margin:BigInt(row.margin),leverage:BigInt(row.leverage),entry:BigInt(row.entry),mark:BigInt(freshInventory.market.mark),side:row.side,terms:HYBRID_TERMS,permissionless:false,profitReserve:BigInt(row.profitCap)}).pnl);}catch{}}
    return {id:row.address,market:marketLabel,side:row.side.toUpperCase(),size:showSol(row.notional),entry:entryLabel?.(BigInt(row.entry))??formatUnits(BigInt(row.entry),18)+" SOL",pnl,disabled:frozen||!usableMark,reason:!usableMark?"Waiting for verified mark":undefined,close:()=>choose(row),actionLabel:row.kind==="pair"?"Close pair":"Close"};
  });
  const orderRows=(inventory?.rows??[]).filter(row=>row.kind==="order");
  const tradeFrozen = frozen || unresolved;
  function choose(row: HybridInventoryRow) { clearReview();setMakerOpen(false);setTarget(row);setMinimumPayout("");setInitialConsent(false); }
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
      <div className="ticket-head"><h2>Trade</h2></div>
      {!authenticated&&inventoryHost&&createPortal(<Positions live={{rows:[],empty:session?(busy?(authPhase==="inventory"?"Syncing positions…":"Verify in your wallet extension…"):"Wallet verification required"):"Connect a wallet to view positions"}}/>,inventoryHost)}
      <>
          <div className="seg">
            <button type="button" aria-pressed={side==="long"} disabled={frozen} onClick={()=>{clearReview();setSide("long");}}>Long</button>
            <button type="button" className="short" aria-pressed={side==="short"} disabled={frozen} onClick={()=>{clearReview();setSide("short");}}>Short</button>
          </div>
          <label className="field hybrid-amount"><span>Margin · SOL</span><input aria-label="Hybrid margin in SOL" inputMode="decimal" placeholder="0.00" autoComplete="off" value={marginInput} disabled={frozen} onChange={e=>{clearReview();setMargin(e.target.value);}}/></label>
          <div className="row between lev-head"><label htmlFor="hybrid-leverage">Leverage</label><b className="green">{leverage}×</b></div>
          <div className="hybrid-detent-slider">
            <input className="slider" id="hybrid-leverage" type="range" min={1} max={100} step={1} value={leverage} aria-valuetext={leverage+" times"} disabled={frozen} onChange={e=>{const next=e.target.valueAsNumber;if(next!==leverage){clearReview();setLeverage(next);if(next%5===0||next===1||next===100)navigator.vibrate?.(8);}}}/>

          </div>
          <div className="quote hybrid-summary">
            <div className="row between"><span>Position size</span><b>{margin>0n?sol(notional):"—"}</b></div>
            <div className="row between"><span>Est. max loss + opening fee</span><b>{margin>0n?sol(margin+(notional*6n+9999n)/10000n+3n):"—"}</b></div>
            <div className="row between"><span>{terms?.absolute?"Funded profit reserve":"Estimated vault profit cap"}</span><b className="green">{terms&&margin>0n?sol(terms.cap):"—"}</b></div>
            <div className="row between"><span>Price protection</span><b>0.5%</b></div>
          </div>
          <button className="primary hybrid-open" type="button" disabled={!session?disabled:!authenticated?frozen:tradeFrozen||!valid} onClick={()=>{if(!session)connect();else if(!authenticated)void run("auth");else void run("prepare");}}>{!session?"Connect wallet":busy?(authPhase==="verify"?"Verify wallet…":authPhase==="inventory"?"Syncing account…":"Working…"):!authenticated?"Reconnect wallet session":riskCap===0?"Market unavailable":leverage>riskCap?"Reduce leverage":`${allowExecution&&terms?.absolute?"Open":"Review"} ${side==="long"?"Long":"Short"}`}</button>
          <div className="row between tiny muted"><span>{allowExecution?"Devnet · Test SOL":"Simulation only"}</span>{authenticated&&<button type="button" disabled={frozen} onClick={()=>void run("inventory")}>Refresh</button>}</div>
          {authenticated&&riskCap===0&&<p className="detail-note">{!freshInventory?"Updating market availability…":`New positions unavailable · ${inventory?.oracleStatus==="Active"?"risk limits":inventory?.oracleStatus}`}</p>}
          {authenticated&&allowExecution&&(unresolved||receipt)&&<div className="quote"><span>{receipt?receipt.state.replaceAll("_"," "):"Check previous transaction"}</span><button type="button" disabled={frozen} onClick={()=>void run("receipt")}>Check receipt</button>{receipt&&<a href={"https://explorer.solana.com/tx/"+receipt.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View transaction</a>}</div>}
          {authenticated&&inventoryHost&&createPortal(<Positions live={{rows:positionRows,empty:freshInventory?"No open positions":"Updating positions…",stale:!freshInventory,history:receiptHistory.length?<div className="position-history"><ul className="receipt-history">{receiptHistory.map(r=><li key={r.signature}><span>{r.state==="FINALIZED_OK"?"Confirmed transaction":"Failed transaction"}</span> <a href={"https://explorer.solana.com/tx/"+r.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">Receipt ↗</a></li>)}</ul><p className="history-note">Finalized receipts saved on this device.</p></div>:undefined,orders:<><div className="row between hybrid-order-tools"><span className="muted tiny">Maker orders</span><button type="button" disabled={frozen} onClick={()=>{clearReview();setTarget(null);setMakerOpen(true);}}>New order</button></div><div className="scroll"><table className="table"><thead><tr><th>Market</th><th>Side</th><th>Size</th><th>Limit</th><th>Action</th></tr></thead><tbody>{orderRows.map(row=><tr key={row.address}><td>{marketLabel}</td><td data-side={row.side.toUpperCase()}>{row.side.toUpperCase()} · {row.leverage}×</td><td>{showSol(row.notional)}</td><td>{formatUnits(BigInt(row.limitPrice),18)}</td><td><button type="button" disabled={frozen} onClick={()=>choose(row)}>Cancel</button></td></tr>)}</tbody></table></div>{orderRows.length===0&&<div className="empty"><b>No open orders</b></div>}</> }}/>,inventoryHost)}
          {authenticated&&<dialog className="hybrid-action-dialog" ref={dialog} aria-label="Trade review" onCancel={e=>{if(busy)e.preventDefault();else{clearReview();setTarget(null);setMakerOpen(false);}}}>
          {status&&<p className="detail-note" role="status">{status}</p>}
          <div className="row between"><b>{makerOpen?"Maker order":target?"Position action":"Confirm trade"}</b><button type="button" disabled={busy} onClick={()=>{clearReview();setTarget(null);setMakerOpen(false);}}>×</button></div>
          {makerOpen&&<div className="quote"><p className="detail-note">Uses the margin, side and leverage in the trade ticket. Orders may be matched and both legs can close together.</p><label className="field">Profit cap per leg · SOL<input inputMode="decimal" value={makerCap} disabled={frozen} onChange={e=>setMakerCap(e.target.value)}/></label><label className="hybrid-consent"><input type="checkbox" checked={makerConsent} onChange={e=>setMakerConsent(e.target.checked)}/>Accept atomic co-close.</label><button type="button" className="primary" disabled={tradeFrozen||!makerValid} onClick={reviewMaker}>Review maker order</button></div>}
          {target&&<div className="quote hybrid-reviewed" aria-label="Selected lifecycle action">
            <div className="row between"><b>{target.kind==="order"?"Cancel maker order":target.kind==="pair"?"Close matched pair":"Close position"}</b><button type="button" disabled={frozen} onClick={()=>{clearReview();setTarget(null);}}>Clear</button></div>
            <p className="detail-note">{target.side.toUpperCase()} · {target.leverage}× · {showSol(target.notional)}</p>
            {target.kind!=="order"&&<label className="field">Minimum payout · SOL<input inputMode="decimal" placeholder="Enter minimum (0 allowed)" value={minimumPayout} disabled={frozen} onChange={e=>{clearReview();setMinimumPayout(e.target.value);}}/></label>}
            {target.kind==="pair"&&<label className="hybrid-consent"><input type="checkbox" checked={initialConsent} disabled={frozen} onChange={e=>{clearReview();setInitialConsent(e.target.checked);}}/>I understand this closes both legs.</label>}
            <button type="button" disabled={tradeFrozen||(target.kind!=="order"&&!validDecimal(minimumPayout,payout))||(target.kind==="pair"&&!initialConsent)} onClick={reviewTarget}>{allowExecution&&target.kind==="position"?"Close position":"Review selected action"}</button>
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
            <div className="row between"><span>{review.review.side==="long"?"Maximum entry":"Minimum entry"}</span><b>{formatUnits(BigInt(review.review.limitPrice),18)} SOL</b></div>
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
          </dialog>}
        </>
      {status && !modalOpen && <p className="detail-note" role="status">{status}</p>}
      {notice&&createPortal(<div className="r07 r07-live hybrid-toast-root"><div className="transaction-notice" data-tone={notice.error?"error":"success"} role="status"><div className="toast-content"><b>{notice.text}</b>{notice.signature&&<a href={"https://explorer.solana.com/tx/"+notice.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View transaction ↗</a>}</div><button type="button" className="notice-close" aria-label="Dismiss notification" onClick={()=>setNotice(null)}>×</button><span className="notice-countdown" aria-hidden="true"><span style={{animation:"hybrid-notice-countdown 10s linear forwards"}}/></span></div></div>,document.body)}
    </aside>
  );
}
