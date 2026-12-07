import {Component} from "react";
import type {ReactNode} from "react";
import type {Navigate} from "../../navigation";
import "../product-story.css";
const layers=[
 {id:"discover",name:"Discover",tag:"NATIVE INDEXER",hero:"Receipts.",accent:"Not estimates.",copy:"Verified migrations and swaps build market history.",facts:["CPI verification","SQLite / OHLCV"],detail:"Source revisions, exact token transfers and canonical order are checked. Cursors and deduplicated events persist history; gaps stay explicit. Alpha uses display-only references."},
 {id:"oracle",name:"Price",tag:"AUTHENTICATED ORACLE",hero:"30s / 300s",accent:"TWAP",copy:"Ordered, authenticated prices gate exposure.",facts:["Freshness","Depth","Divergence"],detail:"Registered publishers authenticate observations. Warmup, stale data, volatility or divergence can block entries. Independent source redundancy and sustained uptime remain unproven."},
 {id:"adaptive",name:"Admit",tag:"RISK ENGINE",hero:"Risk first.",accent:"Leverage second.",copy:"Market conditions and funded capacity decide admission.",facts:["Notional","Exposure","Leverage"],detail:"Program and gateway enforce market and aggregate capacity, evidence and authorization. 100× was demonstrated on one market. The private pilot is bounded and time-limited."},
 {id:"reserve",name:"Back",tag:"MASTER POOL",hero:"Reserve.",accent:"Then open.",copy:"Shared SOL backing, separate position margin.",facts:["Finite profit reserve","Market limits"],detail:"V4 tracks finite obligations across approved markets. LP capital can be lost. Public V4 LP admission is unavailable."},
 {id:"execution",name:"Execute",tag:"WALLET-FIRST",hero:"1 signature.",accent:"Per trade.",copy:"After authentication, review and sign the exact transaction.",facts:["Fee checks","Automatic funding"],detail:"Gateway validates instructions, simulates and submits the authorized packet. Uncertain submissions are reconciled, not blindly duplicated. Alpha has no wallet or network transaction."},
 {id:"protect",name:"Protect",tag:"KEEPER",hero:"Verify.",accent:"Then act.",copy:"Eligible protective targets are simulated and journaled.",facts:["Durable journal","Reconciliation"],detail:"The keeper verifies eligibility before recording and sending an attempt. Live V4 keeper-triggered settlement and continuous independent protection remain unverified."},
 {id:"settlement",name:"Settle",tag:"SOLANA SETTLEMENT",hero:"Close.",accent:"Reconcile.",copy:"Realized PnL and fees settle under program rules.",facts:["Native SOL","Finalized receipts"],detail:"Settlement releases reserved capital. Four prior finalized Devnet user transactions demonstrate manual long and short cycles. The optimized runtime has not been live-soak tested."}
] as const;
const receipts=[
 ["Long · 01","5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa"],
 ["Long · 02","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs"],
 ["Short · 01","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE"],
 ["Short · 02","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE"]
] as const;
type Props={active:boolean;navigate:Navigate;diagnostics?:ReactNode;alpha?:boolean};
export class Protocol extends Component<Props,{selected:number}>{
 state={selected:0};
 render(){const {active,navigate,diagnostics,alpha=false}=this.props;const {selected}=this.state;const l=layers[selected];
 return <section id="risk" className={`view wide editorial-page product-story d9-inner${active?" show":""}`}>
  <div className="d9-head"><span className="d9-eyebrow">THE DARDO STACK / V4</span><h1>From market<br/>to <span>settlement.</span></h1><p>Seven layers. One trade.</p></div>
  <div className="d9-architecture"><div className="d9-steps" role="group" aria-label="Protocol architecture">{layers.map((v,i)=><button type="button" id={v.id} key={v.id} aria-pressed={selected===i} onClick={()=>this.setState({selected:i})}><span>{String(i+1).padStart(2,"0")}</span><b>{v.name}</b><i>{selected===i?"→":""}</i></button>)}</div>
   <div className="d9-light d9-layer"><div className="d9-line"><span className="d9-eyebrow">{l.tag}</span><span className="d9-caption">0{selected+1} / 07</span></div><div className="d9-layer-main" key={l.id} aria-live="polite"><h2>{l.hero}<br/><span>{l.accent}</span></h2><p>{l.copy}</p><div className="d9-facts">{l.facts.map(f=><span key={f}>{f}</span>)}</div></div><details className="d9-details" key={"detail-"+l.id}><summary>Technical details</summary><p>{l.detail}</p></details><div className="d9-line"><button className="d9-dark-link" disabled={selected===0} onClick={()=>this.setState({selected:selected-1})}>← Previous</button>{l.id==="reserve"&&<button className="d9-dark-link" onClick={()=>navigate("vaults")}>Open Pool ↗</button>}<button className="d9-dark-link" onClick={()=>this.setState({selected:(selected+1)%layers.length})}>Next →</button></div></div>
  </div>
  <div id="payoff" className="d9-evidence"><div><span className="d9-eyebrow">PRIVATE DEVNET PILOT</span><h2>100× long & short.</h2><p>0.05 test SOL → 5 SOL notional · Manual closes</p></div><div className="d9-receipts">{receipts.map(([label,sig])=><a key={sig} href={"https://explorer.solana.com/tx/"+sig+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div></div>
  <details id="disclosures" className="d9-details"><summary>Risk, disclosures & evidence</summary><p>{alpha?"Simulation only. Virtual SOL; no transactions.":"Private Devnet. Experimental, unaudited software."} Leverage amplifies losses. Profits are bounded; LP capital is at risk. Unavailable prices may block entry or delay settlement.</p><p>Earlier candidates passed 100 technical and 6 synthetic browser tests. This is not a Mainnet release.</p>{diagnostics}<a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></details>
 </section>;
 }
}
