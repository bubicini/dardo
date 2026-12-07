"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { hybridAutoTerms } from "./hybrid-auto-terms.mjs";
import { hybridPollPlan } from "./hybrid-ticket-poll.mjs";
import { PRICE_MAX, U64_MAX } from "@adaptive-perps/sdk/quote";
import { amount, formatUnits, sol } from "./live/admission";
import type { WalletSession } from "./live/wallet-provider";
import { createHybridReviewClient, type HybridLifecycleRequest, type HybridInventory, type HybridInventoryRow, type HybridReceipt, type ExecutionClient } from "./hybrid-review-client.mjs";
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
  const onMarketRef=useRef(onMarket);onMarketRef.current=onMarket;
  const [sessionExpiry, setSessionExpiry] = useState(0);
  // Do not display or act on the previous wallet during the render before effects reset.
  const [walletScope, setWalletScope] = useState<WalletSession | null>(null);
  const scopeCurrent = walletScope === session;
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
  const [busy, setBusy] = useState(false);
  const [authPhase,setAuthPhase]=useState<"idle"|"verify"|"inventory"|"prepare"|"sign"|"submit">("idle");
  const [status, setStatus] = useState("");
  const [notice,setNotice]=useState<{text:string;error:boolean;signature?:string;pending?:boolean}|null>(null);
  const notifiedReceipt=useRef<string|null>(null);
  const tradeAction=useRef<{id:string;action:"open"|"close"}|null>(null);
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
  useEffect(()=>{if(!scopeCurrent||!session||receipt?.owner!==session.owner||!receipt.state.startsWith("FINALIZED_")||notifiedReceipt.current===receipt.signature)return;notifiedReceipt.current=receipt.signature;setNotice({text:receipt.state==="FINALIZED_OK"?(tradeAction.current?.id===receipt.reviewId?(tradeAction.current.action==="open"?"Position opened":"Position closed"):"Transaction confirmed"):"Transaction failed",error:receipt.state==="FINALIZED_ERR",signature:receipt.signature});},[receipt,scopeCurrent,session]);

  useEffect(() => {
    setWalletScope(session);tradeAction.current=null;
    inventoryLatest.current=null;inventoryAtRef.current=0;setInventoryAt(0);
    setInventory(null); setSessionExpiry(0); setBusy(false); setStatus(""); setNotice(null);
    setReceipt(null); setReceiptChecked(false);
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
  const authenticated = scopeCurrent && sessionExpiry > clock && sessionExpiry > 0;
  const scopedInventory=scopeCurrent&&session&&inventory?.owner===session.owner&&inventory.mint===mint?inventory:null;
  const freshInventory=authenticated&&inventoryAt>0&&clock-inventoryAt<35000?scopedInventory:null;
  useEffect(()=>{onMarketRef.current?.(freshInventory);},[freshInventory]);
  const unresolved = allowExecution && (!receiptChecked || Boolean(receipt && !receipt.state.startsWith("FINALIZED_")));
  const margin=amount(marginInput,"sol"),market=freshInventory?.market,terms=market?hybridAutoTerms(margin,leverage,side,market):null;
  const notional=margin*BigInt(leverage),riskCap=market?.riskCap??0;
  // Poll only the authenticated active owner; no signing or submission.
  useEffect(()=>{
    if(!active||!authenticated||!session||busy||disabled)return;
    const instance=current.current;if(!instance)return;
    let cancelled=false,inFlight=false;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const live=()=>!cancelled&&current.current===instance;
    async function poll(force=false){
      if(!live())return;
      const plan=hybridPollPlan({visible:!document.hidden,inFlight,actionInFlight:actionInFlight.current,unresolved,force,now:Date.now(),inventoryAt:inventoryAtRef.current});
      if(plan.kind==="idle")return;
      clearTimeout(timer);
      if(plan.kind==="wait"){timer=setTimeout(()=>void poll(),plan.delayMs);return;}
      inFlight=true;
      try{
        if(unresolved&&instance!.execution&&!receiptPoll.current){
          receiptPoll.current=true;
          const hadPending=Boolean(instance!.execution.pendingReview());
          try{const row=await instance!.execution.receipt();if(live()){setReceipt(row);setReceiptChecked(true);if(row===null){setStatus(hadPending?"No transaction sent.":"");if(hadPending)setNotice({text:"No transaction sent",error:true});}else if(row.state.startsWith("FINALIZED_"))setStatus("");}}
          catch{/* retain unresolved state; never resend */}
          finally{receiptPoll.current=false;}
        }
        if(!live()||actionInFlight.current)return;
        const next=await instance!.client.readInventory({owner:session!.owner,mint});
        if(live()&&!actionInFlight.current)acceptInventory(next);
      }catch{/* retain last verified snapshot until its existing TTL expires */}
      finally{inFlight=false;if(live())timer=setTimeout(()=>void poll(),unresolved?3000:15000);}
    }
    const wake=()=>{if(!document.hidden)void poll(true);};
    void poll();window.addEventListener("focus",wake);document.addEventListener("visibilitychange",wake);
    return()=>{cancelled=true;clearTimeout(timer);window.removeEventListener("focus",wake);document.removeEventListener("visibilitychange",wake);};
  },[active,authenticated,session,mint,busy,disabled,unresolved]);
  const valid=Boolean(market&&terms&&margin>=10000000n&&notional<=U64_MAX&&notional<=BigInt(market.maxNotional)&&leverage<=riskCap&&terms.limit>0n&&terms.limit<=PRICE_MAX&&(terms.absolute||terms.bps>0n)&&terms.cap>0n&&(!allowExecution||terms.absolute));
  function clearReview(){current.current?.client.clear();setStatus("");}
  async function run(action: "auth" | "prepare" | "inventory" | "lifecycle", request?: HybridLifecycleRequest) {
    const instance = current.current;
    if (!instance || !scopeCurrent || busy || actionInFlight.current || receiptPoll.current || disabled || !session) return;
    actionInFlight.current=true;setBusy(true); setStatus("");
    setAuthPhase(action==="auth"?"verify":action==="inventory"?"inventory":"prepare");
    const live = () => current.current === instance;
    const signForSubmission=async(wire:string)=>{
      const signed=await instance.adapter.signWire(wire);
      if(live()){setAuthPhase("submit");setStatus("Submitting signed transaction…");}
      return signed;
    };
    try {
      if (action === "auth") {
        clearReview(); setInventory(null); const result = await instance.adapter.authenticate();
        if (live()) {setSessionExpiry(result.expiresAt);setAuthPhase("inventory");}
        if (instance.execution) { const row = await instance.execution.receipt(); if(live()){setReceipt(row);setReceiptChecked(true);} }
        const inv=await instance.client.inventory({owner:session.owner,mint});if(live())acceptInventory(inv);
      } else if (action === "prepare") {
        if (!authenticated || !valid || unresolved) return;
        clearReview();
        const prepare = instance.execution?.prepareExecution ?? instance.client.prepare;
        // Use the displayed limit/reserve rather than silently rebasing the user price protection.
        // Gateway independently reads fresh accounts and enforces all admission rules.
        const quote=terms!;if((!quote.absolute&&quote.bps<=0n)||quote.cap<=0n||quote.limit<=0n||quote.limit>PRICE_MAX)throw Error("Capacity unavailable");
        const result = await prepare({
          owner:session.owner,mint,side,margin:String(margin),leverage,limitPrice:String(quote.limit),
          allowPair:false,allowVault:true,...(quote.absolute?{vaultProfitReserve:String(quote.cap)}:{vaultProfitBps:String(quote.bps)}),minProfitCap:quote.absolute?String(quote.cap):"0",minMatchedNotional:"0",
          maxTotalOpenFee: String((notional * 6n + 9999n) / 10000n + 3n),
        });
        if(!live())return;
        if(result.review.legs.length!==1||result.review.legs[0].kind!=="vault"||result.review.legs[0].coClose)throw Error("Independent route required");
        if(instance.execution&&quote.absolute){
          tradeAction.current={id:result.id,action:"open"};
          setAuthPhase("sign");setStatus("Approve in your wallet · max debit "+showSol(result.review.maxWalletDebit));
          const sent=await instance.execution.signAndSubmit({review:result,acceptedDigest:result.digest,acceptCoClose:false,acceptExecution:true,signWire:signForSubmission});
          if(live()){setReceipt(sent.receipt);setReceiptChecked(true);inventoryAtRef.current=0;setInventoryAt(0);setStatus(sent.receipt.state==="PENDING_UNKNOWN"?"Submission status uncertain · checking receipt.":"Checking transaction confirmation…");setNotice({text:sent.receipt.state==="PENDING_UNKNOWN"?"Submission uncertain · checking receipt":"Checking transaction confirmation…",error:false,pending:true,signature:sent.receipt.signature});}
        }else if(!instance.execution){const simulation=await instance.client.signAndValidate({review:result,acceptedDigest:result.digest,acceptCoClose:false,signWire:instance.adapter.signWire});if(live())setNotice({text:"Simulation passed · "+simulation.unitsConsumed+" CU",error:false});}
        else throw Error("Independent execution unavailable");
      } else if (action === "inventory") {
        if (!authenticated) return;
        clearReview();
        const result = await instance.client.inventory({ owner:session.owner, mint });
        if (live()) acceptInventory(result);
      } else if (action === "lifecycle") {
        if (!authenticated || !request || request.action!=="close-position" || unresolved) return;
        clearReview();
        const result = await (instance.execution?.prepareExecution ?? instance.client.prepare)(request);
        if(!live())return;
        if(instance.execution&&request.action==="close-position"&&result.review.action==="close-position"&&!result.review.coClose){
          tradeAction.current={id:result.id,action:"close"};
          setAuthPhase("sign");setStatus("Approve in your wallet · min payout "+showSol(request.minPayout));
          const sent=await instance.execution.signAndSubmit({review:result,acceptedDigest:result.digest,acceptCoClose:false,acceptExecution:true,signWire:signForSubmission});
          if(live()){setReceipt(sent.receipt);setReceiptChecked(true);inventoryAtRef.current=0;setInventoryAt(0);setNotice({text:sent.receipt.state==="PENDING_UNKNOWN"?"Submission uncertain · checking receipt":"Checking close confirmation…",error:false,pending:true,signature:sent.receipt.signature});}
        }else if(!instance.execution&&result.review.action==="close-position"){const simulation=await instance.client.signAndValidate({review:result,acceptedDigest:result.digest,acceptCoClose:false,signWire:instance.adapter.signWire});if(live())setNotice({text:"Simulation passed · "+simulation.unitsConsumed+" CU",error:false});}
        else throw Error("Independent close required");
      }
    } catch (error) {
      if (live()) { clearReview(); if(instance.execution?.pendingReview()){setReceiptChecked(false);setStatus("Checking previous transaction…");setNotice({text:"Checking previous transaction · do not resend",error:false,pending:true});}else if(action==="prepare"||action==="lifecycle"){inventoryAtRef.current=0;setInventoryAt(0);const message=error instanceof Error&&["Market or review changed. No transaction sent.","Wallet signature timed out. No transaction sent.","Close the previous wallet prompt before retrying."].includes(error.message)?error.message:"Trade not sent · market or wallet unavailable.";setStatus(message);setNotice({text:message,error:true});}else setStatus("Private review unavailable. Check the wallet, deployment and market eligibility, then review again."); }
    } finally { actionInFlight.current=false;if (live()) {setBusy(false);setAuthPhase("idle");} }
  }
  const frozen = busy || disabled || !scopeCurrent;
  const usableMark=Boolean(freshInventory?.market&&["Active","Reduce only"].includes(freshInventory.oracleStatus));
  const scopedRows=scopedInventory?.rows??[];
  const unexpectedExposure=scopedRows.some(row=>row.kind!=="position");
  const positionRows=scopedRows.filter(row=>row.kind!=="order").map(row=>{
    let pnl="—";if(usableMark&&row.kind==="position"&&freshInventory?.market){try{const value=protocolQuote({margin:BigInt(row.margin),leverage:BigInt(row.leverage),entry:BigInt(row.entry),mark:BigInt(freshInventory.market.mark),side:row.side,terms:HYBRID_TERMS,permissionless:false,profitReserve:BigInt(row.profitCap)}).pnl;pnl=(value>0n?"+":"")+sol(value);}catch{}}
    return {id:row.address,market:marketLabel,side:row.side.toUpperCase(),size:showSol(row.notional)+" · "+row.leverage+"×",entry:entryLabel?.(BigInt(row.entry))??formatUnits(BigInt(row.entry),18)+" SOL",pnl,disabled:frozen||unresolved||!usableMark||row.kind!=="position",reason:row.kind!=="position"?"Existing unsupported exposure requires operator recovery":!usableMark?"Waiting for verified mark":undefined,close:()=>closePosition(row),actionLabel:"Close"};
  });
  const tradeFrozen = frozen || unresolved || unexpectedExposure;
  function closePosition(row:HybridInventoryRow){
    if(!session||row.kind!=="position"||!market||!usableMark||frozen||unresolved)return;
    try{
      // Existing 0.5% price protection translated into a conservative minimum
      // SOL payout at the adverse execution price. No user-entered amount.
      const mark=BigInt(market.mark);
      const adverse=row.side==="long"?mark*9950n/10000n:(mark*10050n+9999n)/10000n;
      const q=protocolQuote({margin:BigInt(row.margin),leverage:BigInt(row.leverage),entry:BigInt(row.entry),mark:adverse>0n?adverse:1n,side:row.side,terms:HYBRID_TERMS,permissionless:false,profitReserve:BigInt(row.profitCap)});
      void run("lifecycle",{action:"close-position",owner:session.owner,mint,address:row.address,minPayout:String(q.payout)});
    }catch{setNotice({text:"Close unavailable · refresh market",error:true});}
  }
  return (
    <aside className="panel ticket hybrid-ticket" aria-label="Private hybrid review">
      <div className="ticket-head"><h2>Trade</h2><span className="muted tiny">Isolated margin</span></div>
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
          <button className={`primary hybrid-open${side==="short"?" is-short":""}`} type="button" disabled={!session?disabled:!authenticated?frozen:tradeFrozen||!valid} onClick={()=>{if(!session)connect();else if(!authenticated)void run("auth");else void run("prepare");}}>{!session?"Connect wallet":busy?(authPhase==="verify"?"Verify wallet…":authPhase==="inventory"?"Syncing account…":authPhase==="prepare"?"Preparing trade…":authPhase==="sign"?"Sign transaction…":authPhase==="submit"?"Submitting…":"Working…"):!authenticated?"Reconnect wallet session":unresolved?"Confirming…":riskCap===0?"Market unavailable":leverage>riskCap?"Reduce leverage":`${allowExecution?"Open":"Simulate"} ${side==="long"?"Long":"Short"}`}</button>
          <div className="row between tiny muted"><span>{allowExecution?"Devnet · Test SOL":"Simulation only"}</span>{authenticated&&<button type="button" disabled={frozen} onClick={()=>void run("inventory")}>Refresh</button>}</div>
          {authenticated&&riskCap===0&&<p className="detail-note">{!freshInventory?"Updating market availability…":`New positions unavailable · ${inventory?.oracleStatus==="Active"?"risk limits":inventory?.oracleStatus}`}</p>}
          {authenticated&&allowExecution&&unresolved&&<p className="detail-note" role="status">Checking transaction status automatically. {receipt&&<a href={"https://explorer.solana.com/tx/"+receipt.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View transaction ↗</a>}</p>}
          {unexpectedExposure&&<p className="detail-note" role="alert">Existing unsupported exposure detected. New trades blocked; contact operator.</p>}
          {authenticated&&inventoryHost&&createPortal(<Positions live={{rows:positionRows,empty:freshInventory?"No open positions":"Updating positions…",stale:!freshInventory,history:receiptHistory.length?<div className="scroll hybrid-receipts-scroll" tabIndex={0} aria-label="Transaction history"><table className="table hybrid-receipts"><thead><tr><th>Market</th><th>Transaction</th><th>Settlement</th><th>Receipt</th></tr></thead><tbody>{receiptHistory.map(r=><tr key={r.signature}><td>{marketLabel}</td><td>{r.signature.slice(0,8)}…{r.signature.slice(-4)}</td><td className={r.state==="FINALIZED_OK"?"green":"red"}>{r.state==="FINALIZED_OK"?"Finalized":"Failed"}</td><td><a href={"https://explorer.solana.com/tx/"+r.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View ↗</a></td></tr>)}</tbody></table><p className="history-note">Finalized receipts on this device · realized PnL not indexed.</p></div>:undefined }}/>,inventoryHost)}
        </>
      {scopeCurrent && status && <p className="detail-note" role="status">{status}</p>}
      {scopeCurrent&&notice&&createPortal(<div className="r07 r07-live hybrid-toast-root"><div className="transaction-notice" data-tone={notice.pending?"pending":notice.error?"error":"success"} role="status"><span className="toast-symbol" aria-hidden="true">{notice.pending?<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5"/><path d="M10 6v4l3 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>:notice.error?<svg viewBox="0 0 20 20" fill="none"><path d="m6 6 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>:<svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>}</span><div className="toast-content"><b>{notice.text}</b>{notice.signature&&<a href={"https://explorer.solana.com/tx/"+notice.signature+"?cluster=devnet"} target="_blank" rel="noreferrer">View transaction ↗</a>}</div><button type="button" className="notice-close" aria-label="Dismiss notification" onClick={()=>setNotice(null)}>×</button><span className="notice-countdown" aria-hidden="true"><span style={{animation:"hybrid-notice-countdown 10s linear forwards"}}/></span></div></div>,document.body)}
    </aside>
  );
}
