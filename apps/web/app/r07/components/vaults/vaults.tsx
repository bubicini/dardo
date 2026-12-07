import { useState } from "react";
import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import type { PreviewVault } from "../../preview/fixtures";
import type { ReactNode } from "react";
import "../product-story.css";

const stages=[
 {title:"Fund",label:"Available capacity",detail:"Liquidity providers supply the SOL capital that backs the protocol's bounded payout obligations. Capital is exposed to trader profits; returns are not guaranteed.",reserved:0,free:100},
 {title:"Reserve",label:"Risk admission",detail:"Before opening, V4 evaluates market and shared capacity and locks a finite maximum gross profit reserve. Margin is held separately per position.",reserved:30,free:70},
 {title:"Settle",label:"Close / protection",detail:"A voluntary close or eligible protective settlement realizes bounded PnL and fees, releases the reserve and reconciles the shared capital. This can increase or decrease LP capital.",reserved:0,free:100}
] as const;
export function Vaults({active,navigate,example,controls,marketLabel="TROLL / SOL",status="Locked",alpha=false,shared=false}:{active:boolean;navigate:Navigate;example:PreviewVault;controls?:ReactNode;marketLabel?:string;status?:string;alpha?:boolean;shared?:boolean}){
 const [step,setStep]=useState(0),stage=stages[step],master=alpha||shared;
 return <section id="vaults" className={`view wide editorial-page product-story${active?" show":""}`}>
  <div className="page-hero"><DotMatrix active={active}/><div className="eyebrow">DARDO V4 / LIQUIDITY</div><h1>One Master Pool.<br/><span className="green">Capital with purpose.</span></h1><p>A shared settlement reserve for eligible markets, with position-level obligations and market-level risk limits. Built to make capital usable without promising unlimited payouts.</p></div>
  <div className="story-pool"><div className="story-flow" aria-label="Illustrative Master Pool flow">
   <div className="story-flow-head"><span className="index">CAPITAL FLOW / INTERACTIVE MODEL</span><span className="tiny muted">Illustration · not live balances</span></div>
   <div className="story-flow-tabs" role="group" aria-label="Capital flow stage">{stages.map((s,i)=><button type="button" key={s.title} aria-pressed={step===i} className={step===i?"story-selected":""} onClick={()=>setStep(i)}><span className="index">0{i+1}</span> {s.title}</button>)}</div>
   <div className="story-flow-map"><div className="story-node"><span className="index">INPUT</span><b>LP capital</b><small>Native SOL</small></div><div className="story-connector" data-active={step===0}/><div className="story-node story-master"><span className="index">V4</span><b>Master Pool</b><small>Shared backing</small><div className="allocation"><i style={{width:stage.reserved+"%"}}/></div></div><div className="story-connector" data-active={step!==0}/><div className="story-node"><span className="index">{stage.title.toUpperCase()}</span><b>{stage.label}</b><small>{step===1?"Position reserve":step===2?"Release / reconcile":"Admission capacity"}</small></div></div>
   <div className="story-flow-description" aria-live="polite"><span className="index">0{step+1} / {stage.title.toUpperCase()}</span><h2>{stage.label}</h2><p>{stage.detail}</p><div className="row between tiny muted"><span>{stage.reserved}% illustrative reserved</span><span>{stage.free}% illustrative unreserved</span></div></div>
  </div><section className="vault-ledger"><div className="section-line row between"><div><span className="index">{alpha?"VIRTUAL LEDGER":shared?"PRIVATE V4 PILOT":"LEGACY MARKET LEDGER"}</span><h2>{master?"Master Pool":marketLabel}</h2></div><span className="lock-label">● {shared&&!alpha?"Not available here":status}</span></div>
   <div className="vault-total"><span className="label">Accounted capital</span><b>{shared&&!alpha?"—":example.capital} <small>{shared&&!alpha||example.capital==="—"?"":"SOL"}</small></b></div>
   <div className="allocation"><i style={{width:shared&&!alpha?"0%":example.allocationWidth}}/></div>
   <div className="allocation-labels"><div><span className="green">●</span> Reserved <b>{shared&&!alpha?"—":example.reserved}</b></div><div><span className="muted">●</span> Unreserved <b>{shared&&!alpha?"—":example.unreserved}</b></div></div>
   <div className="vault-facts"><div><span>Reserved utilization</span><b>{shared&&!alpha?"—":example.utilization}</b></div><div><span>Withdrawable capital</span><b>{shared&&!alpha?"—":example.withdrawable}</b></div></div>
   {shared&&!alpha?<p className="footnote">The private V4 gateway does not expose a verified shared-pool balance or LP management here. No live LP action is offered.</p>:controls??<div className="row"><button disabled>Deposit liquidity</button><button disabled>Withdraw liquidity</button></div>}
   <p className="footnote">{alpha?"Virtual capital only. This is not a deposit or yield product.":shared?"Historical pilot reconciliation (Dec 6): 51.005898968 test SOL, all three markets flat and no unresolved exposure. This is not a current balance.":"Legacy isolated vault: LP changes require flat exposure. Unreserved is not necessarily withdrawable."}</p>
  </section></div>
  <div className="feature-band secondary"><div><span className="index">CAPACITY</span><b>Shared, not unlimited.</b><p>Market caps and shared reserve budgets constrain aggregate obligations.</p></div><div><span className="index">ACCOUNTING</span><b>Funded upside.</b><p>Position profit is bounded by the reserved amount. A reserve is not a guaranteed return.</p></div><div><span className="index">SETTLEMENT</span><b>Release and reconcile.</b><p>Close or eligible keeper settlement releases reserved capital; LPs bear risk.</p></div></div>
  <div className="page-note"><div><span className="index">UNDER THE HOOD</span><h3>Capital is part of the risk engine.</h3><p>See how price integrity, reserves and settlement work together.</p></div><button className="text-button" onClick={()=>navigate("risk")}>Explore architecture →</button></div>
 </section>;
}
