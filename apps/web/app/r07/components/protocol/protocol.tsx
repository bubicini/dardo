import {useState} from "react";
import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import type {ReactNode} from "react";
import "../product-story.css";

const layers=[
 {id:"discover",name:"Discover",tag:"INDEXER",title:"Find the market.",copy:"Verified pool migrations and swap receipts.",nodes:["Pool","Receipt","Catalog"],facts:["Canonical migration","CPI verification","SQLite / OHLCV"],detail:"Beta checks source revisions, token transfers and canonical order. Deduplicated events and cursors preserve history; gaps remain explicit. Alpha references are display-only."},
 {id:"oracle",name:"Price",tag:"ORACLE",title:"Authenticate the price.",copy:"Ordered observations, freshness and TWAP.",nodes:["Source","Publisher","Feed"],facts:["30s / 300s TWAP","Depth","Divergence"],detail:"Registered publishers authenticate observations. Warmup, stale data, volatility or divergence can block entry. Independent source redundancy and continuous uptime remain unproven."},
 {id:"adaptive",name:"Admit",tag:"RISK ENGINE",title:"Risk sets the leverage.",copy:"Market conditions and capacity gate exposure.",nodes:["Price","Risk","Entry"],facts:["Notional","Leverage","Exposure"],detail:"Program and gateway enforce market and aggregate capacity, evidence and admission. 100× was demonstrated on CLAUDIA/SOL, not every market. The private pilot has finite authorization."},
 {id:"reserve",name:"Back",tag:"MASTER POOL",title:"Reserve before entry.",copy:"Shared SOL backing, isolated position margin.",nodes:["Capital","Reserve","Position"],facts:["Finite profit reserve","Market limits","Shared capacity"],detail:"V4 shares backing across approved markets; position obligations remain bounded. LP capital can be lost. Public V4 LP admission is unavailable."},
 {id:"execution",name:"Execute",tag:"WALLET-FIRST",title:"Review. Sign. Execute.",copy:"One trade signature after authentication.",nodes:["Review","Wallet","Solana"],facts:["Exact transaction","Fee checks","Auto funding"],detail:"Gateway validates instructions, simulates and submits the authorized packet. Uncertain submissions are reconciled, not blindly duplicated. Alpha has no wallet or on-chain transaction."},
 {id:"protect",name:"Protect",tag:"KEEPER",title:"Protect the lifecycle.",copy:"Verify eligible targets before protective settlement.",nodes:["Target","Verify","Journal"],facts:["Simulation","Durable journal","Reconciliation"],detail:"The keeper checks eligibility and records attempts before sending. Live V4 keeper-triggered settlement and continuous independent protection are not yet demonstrated."},
 {id:"settlement",name:"Settle",tag:"SETTLEMENT",title:"Close the loop.",copy:"Bounded PnL, reserve release and receipts.",nodes:["Close","Reconcile","Receipt"],facts:["Native SOL","Program rules","Finalized receipts"],detail:"Voluntary closes settle under program rules. Four prior finalized Devnet transactions demonstrate a manual long and short cycle. The optimized runtime has not been live-soak tested."}
] as const;
const receipts=[
 ["LONG · receipt 1","5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa"],
 ["LONG · receipt 2","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs"],
 ["SHORT · receipt 1","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE"],
 ["SHORT · receipt 2","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE"]
] as const;

export function Protocol({active,navigate,diagnostics,alpha=false}:{active:boolean;navigate:Navigate;diagnostics?:ReactNode;alpha?:boolean}){
 const [selected,setSelected]=useState(0),layer=layers[selected];
 return <section id="risk" className={`view wide editorial-page protocol-page product-story story-inner${active?" show":""}`}>
  <div className="page-hero story-page-head"><DotMatrix active={active}/><div className="eyebrow">THE DARDO STACK / V4</div><h1>From market to <span className="green">settlement.</span></h1><p>Seven layers. One trade.</p></div>
  <div className="story-panel story-architecture">
   <div className="story-steps" role="group" aria-label="Protocol architecture">{layers.map((l,i)=><button id={l.id} key={l.id} aria-pressed={selected===i} onClick={()=>setSelected(i)}><span>{String(i+1).padStart(2,"0")}</span>{l.name}</button>)}</div>
   <div className="story-layer" key={layer.id} aria-live="polite"><div className="story-layer-copy"><span className="story-kicker">{layer.tag}</span><h2>{layer.title}</h2><p>{layer.copy}</p><div className="story-chips">{layer.facts.map(f=><span key={f}>{f}</span>)}</div></div>
    <div className="story-mini story-architecture-visual" aria-hidden="true">{layer.nodes.map((n,i)=><div className="story-mini-node" key={n}><i/><span>{n}</span>{i<2&&<b className="story-mini-line"/>}</div>)}</div>
    <details className="story-details"><summary>Technical details</summary><p>{layer.detail}</p></details>
    <div className="story-bottom"><button className="story-link" disabled={selected===0} onClick={()=>setSelected(i=>i-1)}>← Previous</button>{layer.id==="reserve"&&<button className="story-link" onClick={()=>navigate("vaults")}>Open Pool ↗</button>}<button className="story-link" onClick={()=>setSelected(i=>(i+1)%layers.length)}>Next →</button></div>
   </div>
  </div>
  <div className="story-panel story-verification" id="payoff"><div><span className="story-kicker">VERIFIED DEVNET PILOT</span><h2>100× <span className="green">long & short.</span></h2><p>0.05 test SOL → 5 SOL notional · Manual closes</p></div><div className="story-receipts">{receipts.map(([label,signature])=><a key={signature} href={"https://explorer.solana.com/tx/"+signature+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div><details className="story-details"><summary>Engineering evidence</summary><p>Earlier accepted candidates: 100 technical and 6 synthetic browser tests across Alpha and Beta. Typecheck and build passed. Not a new live deployment.</p><a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></details></div>
  <details id="disclosures" className="story-panel story-details story-risk"><summary>Risk & disclosures</summary><p>{alpha?"Alpha is a simulation with virtual SOL; no transactions or real funds.":"Private Devnet only. Experimental, unaudited software."}</p><p>Leverage amplifies losses. Profit is bounded; LP capital is at risk. Unavailable prices can halt entry or delay settlement. No Mainnet readiness or guaranteed returns.</p>{diagnostics}</details>
 </section>;
}
