import {Component} from "react";
import type {ReactNode} from "react";
import type {Navigate} from "../../navigation";
import type {PreviewVault,PreviewMarket} from "../../preview/fixtures";
import {CommunityPools} from "../alpha-editorial";
import "../product-story.css";

type Props={active:boolean;navigate:Navigate;example:PreviewVault;controls?:ReactNode;marketLabel?:string;status?:string;alpha?:boolean;shared?:boolean;markets?:readonly PreviewMarket[]};
const stages=[{name:"Fund",title:"Capital enters.",copy:"LP capital provides shared SOL backing."},{name:"Reserve",title:"Back the trade.",copy:"Profit capacity is reserved before entry."},{name:"Settle",title:"Release the reserve.",copy:"Realized PnL updates the pool."}];
export class Vaults extends Component<Props,{step:number;allocation:number;model:boolean}>{
 state={step:1,allocation:30,model:!!this.props.alpha};
 componentDidUpdate(previous:Props){if(this.props.alpha&&this.props.active&&!previous.active&&!this.state.model)this.setState({model:true});}
 render(){const {active,navigate,example,controls,marketLabel="TROLL / SOL",status="Locked",alpha=false,shared=false,markets=[]}=this.props;const {step,allocation,model}=this.state;const actual=alpha&&!model;const actualPercent=Math.max(0,Math.min(100,Number.parseFloat(example.utilization)||0));const reserved=actual?Math.round(actualPercent):step===1?allocation:0;const stage=stages[step];
 return <section id="vaults" className={`view wide editorial-page product-story markets-editorial${active?" show":""}`}>
  <div className="page-hero r13-clean-header" data-story-reveal=""><h1>One pool.<br/><span className="green">More markets.</span></h1><p>{alpha?"Explore shared SOL backing with virtual capital.":"Adaptive liquidity. Shared SOL backing."}</p></div>
  <div className="d9-pool-layout" data-story-reveal="">
   <div className={`d9-light d9-pool-art${actual?" r16-actual-pool":""}`}><div className="d9-line"><span className="d9-eyebrow">{actual?"POOL ALLOCATION":"CAPITAL MODEL"}</span>{alpha?<div className="r14-pool-switch" role="group" aria-label="Pool visualization"><button type="button" aria-pressed={!model} onClick={()=>this.setState({model:false})}>Pool</button><button type="button" aria-pressed={model} onClick={()=>this.setState({model:true})}>Model</button></div>:<span className="d9-caption">Illustrative · 100 units</span>}</div>
    <div className="d9-pool-numbers" aria-live="polite"><div><strong>{actual?Number((100-actualPercent).toFixed(2)):100-reserved}<small>%</small></strong><span>Unreserved</span></div><div><strong>{actual?Number(actualPercent.toFixed(2)):reserved}<small>%</small></strong><span>Reserved</span></div></div>
    <div className="d9-pixels" role="img" aria-label={actual?`${actualPercent}% of virtual pool capacity reserved`:`${reserved} of 100 illustrative units reserved`}>{Array.from({length:100},(_,i)=><i key={i} data-reserved={i<reserved} style={{transitionDelay:`${(i%20)*12}ms`}}/>)}</div>
    <div className="d9-line d9-pool-legend"><span><i/> Unreserved</span><span><i/> Reserved</span></div>
    {actual?<div className="r14-pool-actual"><div><span>Total virtual capital</span><b>{example.capital} SOL</b></div><div><span>Reserved</span><b>{example.reserved}</b></div><div><span>Unreserved</span><b>{example.unreserved}</b></div></div>:<><label className="d9-range"><span>Try an allocation</span><input aria-label="Illustrative allocation" type="range" min="5" max="85" step="5" value={allocation} onChange={e=>this.setState({allocation:e.currentTarget.valueAsNumber,step:1})}/><b>{allocation}%</b></label>
    <div className="d9-tabs" role="group" aria-label="Capital flow stage">{stages.map((s,i)=><button type="button" key={s.name} aria-pressed={step===i} onClick={()=>this.setState({step:i})}>{s.name}</button>)}</div>
    <div className="d9-stage" aria-live="polite" key={step}><h2>{stage.title}</h2><p>{stage.copy}</p></div></>}
    {actual&&<p className="r16-pool-note"><b>Capital follows open trades.</b><span>Reserves unlock at settlement. No open trades, no reserved capital.</span></p>}
   </div>
   <div className="d9-pool-info d12-pool-info">
    <div className="d11-engine"><h3>Hybrid Liquidity Engine.</h3><p>Adaptive capital for admitted exposure.</p><div className="d11-engine-flow" aria-label="Shared capital, bounded reserves, settlement"><span>Allocate</span><i>→</i><span>Reserve</span><i>→</i><span>Release</span></div></div>
    <div className="d12-pool-capital"><div className="d9-line"><span className="d9-caption">{alpha?"Virtual Master Pool":shared?"Master Pool · Historical":marketLabel}</span><span className="d9-caption">{shared&&!alpha?"Dec 6 · Test SOL":!alpha?status:""}</span></div><strong className="d9-capital">{shared&&!alpha?"51.0059":example.capital}<small> SOL</small></strong></div>
    {shared&&!alpha?<p className="d9-caption">Last reconciliation; not live. V4 liquidity actions unavailable.</p>:<><div className="d9-ledger"><div><span>Active reserves</span><b>{example.reserved}</b></div><div><span>Unreserved capital</span><b>{example.unreserved}</b></div><div><span>Capacity in use</span><b>{example.utilization}</b></div>{!alpha&&<div><span>Withdrawable</span><b>{example.withdrawable}</b></div>}</div>{controls}{!alpha&&<small className="d9-caption">LP changes require flat exposure.</small>}</>}
    {alpha&&<details className="d9-details r25-fee-model"><summary>Fee participation · Planned</summary><p>We are designing a distribution of realized trading fees across the Master Pool, traders, liquidity providers, market makers and the Dardo treasury. Allocation rules and proportions are in development.</p></details>}<details className="d9-details"><summary>Capital mechanics</summary><p>Margin stays separate. Reserves back open exposure. Settlement changes shared capital. {alpha?"Deposits acquire proportional shares; withdrawals are available when all positions are closed.":"Unreserved capital is not necessarily withdrawable."}</p></details><button className="d9-quiet" onClick={()=>navigate("risk")}>Explore the risk engine →</button>
   </div>
  </div>
  {alpha&&<CommunityPools markets={markets} active={active}/>}
 </section>;
 }
}
