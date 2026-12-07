import {Component} from "react";
import type {ReactNode} from "react";
import type {Navigate} from "../../navigation";
import type {PreviewVault} from "../../preview/fixtures";
import "../product-story.css";

type Props={active:boolean;navigate:Navigate;example:PreviewVault;controls?:ReactNode;marketLabel?:string;status?:string;alpha?:boolean;shared?:boolean};
const stages=[{name:"Fund",title:"Capital enters.",copy:"LP capital provides shared SOL backing."},{name:"Reserve",title:"Back the trade.",copy:"Profit capacity is reserved before entry."},{name:"Settle",title:"Release the reserve.",copy:"Realized PnL updates the pool."}];
export class Vaults extends Component<Props,{step:number;allocation:number}>{
 state={step:1,allocation:30};
 render(){const {active,navigate,example,controls,marketLabel="TROLL / SOL",status="Locked",alpha=false,shared=false}=this.props;const {step,allocation}=this.state;const reserved=step===1?allocation:0;const stage=stages[step];
 return <section id="vaults" className={`view wide editorial-page product-story d9-inner${active?" show":""}`}>
  <div className="d9-head"><span className="d9-eyebrow">THE MASTER POOL</span><h1>One pool.<br/><span>More markets.</span></h1><p>Shared capital. Position-level reserves.</p></div>
  <div className="d9-pool-layout">
   <div className="d9-light d9-pool-art"><div className="d9-line"><span className="d9-eyebrow">CAPITAL MODEL</span><span className="d9-caption">Illustrative · 100 units</span></div>
    <div className="d9-pool-numbers" aria-live="polite"><div><strong>{100-reserved}<small>%</small></strong><span>Unreserved</span></div><div><strong>{reserved}<small>%</small></strong><span>Reserved</span></div></div>
    <div className="d9-pixels" role="img" aria-label={`${reserved} of 100 illustrative units reserved`}>{Array.from({length:100},(_,i)=><i key={i} data-reserved={i<reserved} style={{transitionDelay:`${(i%20)*12}ms`}}/>)}</div>
    <div className="d9-line d9-pool-legend"><span><i/> Unreserved</span><span><i/> Reserved</span></div>
    <label className="d9-range"><span>Try an allocation</span><input aria-label="Illustrative allocation" type="range" min="5" max="85" step="5" value={allocation} onChange={e=>this.setState({allocation:e.currentTarget.valueAsNumber,step:1})}/><b>{allocation}%</b></label>
    <div className="d9-tabs" role="group" aria-label="Capital flow stage">{stages.map((s,i)=><button type="button" key={s.name} aria-pressed={step===i} onClick={()=>this.setState({step:i})}>{s.name}</button>)}</div>
    <div className="d9-stage" aria-live="polite" key={step}><h2>{stage.title}</h2><p>{stage.copy}</p></div>
   </div>
   <div className="d9-pool-info"><div><span className="d9-eyebrow">{alpha?"VIRTUAL LEDGER":shared?"HISTORICAL DEVNET PILOT":"LEGACY VAULT"}</span><h2>{alpha||shared?"Master Pool":marketLabel}</h2><strong className="d9-capital">{shared&&!alpha?"51.0059":example.capital}<small> SOL</small></strong><span className="d9-caption">{shared&&!alpha?"Last reconciliation · Dec 6 · Test SOL":status}</span></div>
    {shared&&!alpha?<p className="d9-caption">Flat at stop. Not a live balance.<br/>V4 LP actions unavailable.</p>:<><div className="d9-ledger"><div><span>Reserved</span><b>{example.reserved}</b></div><div><span>Unreserved</span><b>{example.unreserved}</b></div><div><span>Utilization</span><b>{example.utilization}</b></div>{!alpha&&<div><span>Withdrawable</span><b>{example.withdrawable}</b></div>}</div>{!alpha&&controls}<small className="d9-caption">{alpha?"Virtual capital · No deposits":"LP changes require flat exposure."}</small></>}
    <details className="d9-details"><summary>Capital & risk</summary><p>LPs can lose capital. Trader margin is separate. Gross profit is capped by reserves; unreserved capital is not necessarily withdrawable.</p></details><button className="d9-quiet" onClick={()=>navigate("risk")}>Explore the risk engine →</button>
   </div>
  </div>
 </section>;
 }
}
