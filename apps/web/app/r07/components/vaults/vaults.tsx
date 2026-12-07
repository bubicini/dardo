import {useState} from "react";
import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import type {PreviewVault} from "../../preview/fixtures";
import type {ReactNode} from "react";
import "../product-story.css";

const stages=[
 {name:"Fund",title:"Capital enters.",copy:"LP capital supplies shared SOL backing.",label:"Available capacity"},
 {name:"Reserve",title:"Exposure is backed.",copy:"Lock a finite profit reserve before entry.",label:"Reserved capacity"},
 {name:"Settle",title:"Release and reconcile.",copy:"Realized PnL changes capital; the reserve is released.",label:"Settled"}
] as const;
export function Vaults({active,navigate,example,controls,marketLabel="TROLL / SOL",status="Locked",alpha=false,shared=false}:{active:boolean;navigate:Navigate;example:PreviewVault;controls?:ReactNode;marketLabel?:string;status?:string;alpha?:boolean;shared?:boolean}){
 const [step,setStep]=useState(0),[allocation,setAllocation]=useState(30),s=stages[step],used=step===1?allocation:0,master=alpha||shared;
 return <section id="vaults" className={`view wide editorial-page product-story story-inner${active?" show":""}`}>
  <div className="page-hero story-page-head"><DotMatrix active={active}/><div className="eyebrow">LIQUIDITY / V4</div><h1>One <span className="green">Master Pool.</span></h1><p>Shared capital. Funded exposure.</p></div>
  <div className="story-pool-layout">
   <div className="story-panel story-pool-visual"><div className="story-top"><span className="story-kicker">CAPITAL FLOW</span><span className="story-tag">Interactive model</span></div>
    <div className="story-tabs" role="group" aria-label="Capital flow stage">{stages.map((v,i)=><button key={v.name} aria-pressed={step===i} onClick={()=>setStep(i)}>{v.name}</button>)}</div>
    <div className="story-pool-map" data-stage={step}>
     <div className="story-pool-node"><span className="story-node-icon" aria-hidden="true">↓</span><b>LP capital</b><small>SOL</small></div>
     <div className="story-wire" data-on={step===0}><i/></div>
     <div className="story-pool-core">
      <svg viewBox="0 0 140 140" aria-hidden="true"><circle cx="70" cy="70" r="58" fill="none" stroke="#23312a" strokeWidth="10"/><circle cx="70" cy="70" r="58" fill="none" stroke="#00ff8d" strokeWidth="10" strokeLinecap="round" pathLength="100" strokeDasharray={used+" 100"} transform="rotate(-90 70 70)" className="story-ring"/></svg>
      <div><small>MASTER POOL</small><strong>{100-used}%</strong><small>available*</small></div>
     </div>
     <div className="story-wire" data-on={step!==0}><i/></div>
     <div className="story-pool-node"><span className="story-node-icon" aria-hidden="true">{step===2?"✓":"↗"}</span><b>{step===2?"Settlement":"Positions"}</b><small>{step===2?"Reconciled":"Bounded upside"}</small></div>
    </div>
    <div className="story-flow-description" aria-live="polite"><div><h2>{s.title}</h2><p>{s.copy}</p></div><span className="story-tag">{s.label}</span></div>
    <label className="story-range"><span>Illustrative allocation</span><input aria-label="Illustrative allocation" type="range" min="5" max="85" step="5" value={allocation} onChange={e=>{setAllocation(e.target.valueAsNumber);setStep(1);}}/><b>{used}% reserved</b></label>
    <small className="story-note">*Illustration, not a balance or withdrawal quote.</small>
   </div>
   <section className="story-panel story-pool-ledger"><div className="story-top"><span className="story-kicker">{alpha?"VIRTUAL LEDGER":shared?"DEVNET PILOT":"LEGACY VAULT"}</span><span className="story-tag">{shared&&!alpha?"Historical":status}</span></div>
    <h2>{master?"Master Pool":marketLabel}</h2>
    <div className="story-ledger-total"><span>{shared&&!alpha?"Last reconciled · Dec 6":"Accounted capital"}</span><strong>{shared&&!alpha?"51.0059":example.capital} <small>SOL</small></strong></div>
    {shared&&!alpha?<><div className="story-chips"><span>Flat exposure at stop</span><span>Test SOL</span></div><small className="story-note">Not a live balance. V4 LP actions unavailable.</small></>:<><div className="allocation"><i style={{width:example.allocationWidth}}/></div><div className="story-ledger-row"><span>Reserved</span><b>{example.reserved}</b></div><div className="story-ledger-row"><span>Unreserved</span><b>{example.unreserved}</b></div><div className="story-ledger-row"><span>Utilization</span><b>{example.utilization}</b></div>{!alpha&&<><div className="story-ledger-row"><span>Withdrawable</span><b>{example.withdrawable}</b></div>{controls}</>}<small className="story-note">{alpha?"Virtual SOL only. No deposits.":"LP entry and exit require flat exposure."}</small></>}
    <details className="story-details"><summary>Capital & risk</summary><p>Trader margin is separate from LP backing. Reserves cap gross profit; LPs can lose capital. Unreserved capital is not necessarily withdrawable.</p></details>
   </section>
  </div>
  <div className="story-bottom"><div className="story-chips"><span>Shared backing</span><span>Position reserves</span><span>Native SOL settlement</span></div><button className="story-link" onClick={()=>navigate("risk")}>See the risk engine ↗</button></div>
 </section>;
}
