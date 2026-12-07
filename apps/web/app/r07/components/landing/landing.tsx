import {useState} from "react";
import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import "../product-story.css";

const features=[
 {name:"Trade",title:"Beyond spot.",copy:"Long or short graduated memecoins.",tags:["Native SOL","Wallet-first"],nodes:["Market","Margin","Sign"]},
 {name:"Risk",title:"Leverage with limits.",copy:"Price integrity and funded capacity gate exposure.",tags:["Adaptive leverage","Authenticated prices"],nodes:["Price","Risk","Admission"]},
 {name:"Pool",title:"Shared backing.",copy:"Reserve the upside before opening.",tags:["Master Pool","Position reserves"],nodes:["LP capital","Reserve","Settle"]},
 {name:"Data",title:"Our own data layer.",copy:"Verified receipts power native market history.",tags:["Oracle","Keeper","Indexer"],nodes:["On-chain","Verify","Index"]}
] as const;
export function Landing({active,navigate,alpha=false,live=false,hybrid=false}:{active:boolean;navigate:Navigate;alpha?:boolean;live?:boolean;hybrid?:boolean}){
 const [selected,setSelected]=useState(0),f=features[selected];
 return <section id="landing" className={`view product-story story-landing${active?" show":""}`}>
  <div className="hero r4hero">
   <DotMatrix active={active} variant="hero"/>
   <div className="hero-copy">
    <div className="eyebrow"><i className="dot"/> BUILT ON SOLANA</div>
    <h1>Trade the<br/>long <span className="green">tail.</span></h1>
    <p>Memecoin perpetuals. Long or short.<br/>One terminal. Native SOL.</p>
    <div className="row hero-actions"><button className="primary" data-go="trade" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} ↗</button><button className="story-outline" data-go="risk" onClick={()=>navigate("risk")}>How it works →</button></div>
    <small className="story-mode">{alpha?"Simulation · Virtual SOL":live?hybrid?"Private Devnet · Test SOL":"Devnet · Test SOL":"Sample preview"}</small>
   </div>
  </div>
  <div className="story-wrap">
   <div className="story-stats" aria-label="Dardo pilot highlights">
    <div><span className="story-kicker">DEVNET PILOT</span><strong className="green">100×</strong><small>Long & short demonstrated</small></div>
    <div><span className="story-kicker">WALLET-FIRST</span><strong>1 signature</strong><small>Per trade, after authentication</small></div>
    <div><span className="story-kicker">OWN INFRASTRUCTURE</span><strong>Native stack</strong><small>Oracle · Keeper · Indexer</small></div>
   </div>
   <div className="story-landing-feature">
    <div className="story-intro"><span className="story-kicker">THE EDGE</span><h2>Spot is only<br/><span className="green">half the market.</span></h2><p>Built for the tokens traders already watch.</p><button className="story-outline" onClick={()=>navigate("markets")}>Explore markets ↗</button></div>
    <div className="story-panel story-feature">
     <div className="story-tabs" role="group" aria-label="Explore Dardo">{features.map((v,i)=><button key={v.name} aria-pressed={selected===i} onClick={()=>setSelected(i)}>{v.name}</button>)}</div>
     <div className="story-feature-body" key={f.name} aria-live="polite"><div><h3>{f.title}</h3><p>{f.copy}</p><div className="story-chips">{f.tags.map(t=><span key={t}>{t}</span>)}</div></div><div className="story-mini" aria-hidden="true">{f.nodes.map((n,i)=><div className="story-mini-node" key={n}><i/><span>{n}</span>{i<2&&<b className="story-mini-line"/>}</div>)}</div></div>
     <button className="story-link" onClick={()=>navigate(selected===2?"vaults":"risk")}>{selected===2?"Explore Pool":"Explore architecture"} ↗</button>
    </div>
   </div>
   <div className="story-proof-strip"><span className="story-kicker">BUILT. TESTED. PROVEN ON DEVNET.</span><b>4 finalized pilot transactions</b><button className="story-link" onClick={()=>navigate("risk")}>View evidence ↗</button></div>
  </div>
 </section>;
}
