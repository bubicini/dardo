import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import "../product-story.css";

export function Landing({active,navigate,alpha=false,live=false,hybrid=false}:{active:boolean;navigate:Navigate;alpha?:boolean;live?:boolean;hybrid?:boolean}){
 return <section id="landing" className={`view product-story${active?" show":""}`}>
  <div className="hero r4hero d9-hero"><DotMatrix active={active} variant="hero"/><div className="hero-copy">
   <span className="d9-eyebrow">PERPETUALS ON SOLANA</span>
   <h1>Trade the<br/>long <span>tail.</span></h1>
   <p>Long or short the memecoins you follow.</p>
   <div className="d9-actions"><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} <span>↗</span></button><button className="d9-quiet" onClick={()=>navigate("risk")}>How it works <span>→</span></button></div>
   <small>{alpha?"Simulation · Virtual SOL":live?hybrid?"Private Devnet · Test SOL":"Devnet · Test SOL":"Sample preview"}</small>
  </div></div>
  <div className="d9-wrap">
   <div className="d9-proof"><div><span className="d9-eyebrow">PRIVATE DEVNET PILOT</span><strong>100<span>×</span></strong><p>Long and short. Demonstrated on CLAUDIA.</p></div><div className="d9-proof-meta"><span>0.05 test SOL margin</span><span className="d9-arrow">↓</span><b>5 SOL notional</b><button className="d9-quiet" onClick={()=>navigate("risk")}>4 finalized transactions ↗</button></div></div>
   <div className="d9-editorial"><div><span className="d9-eyebrow">WALLET-FIRST</span><h2>One signature.<br/>No separate deposit.</h2><p>After authentication, review and sign your trade.</p></div><button className="d9-dark-button" onClick={()=>navigate("trade")}>Explore the terminal ↗</button></div>
   <div className="d9-last"><div><span className="d9-eyebrow">BUILT END TO END</span><h2>Our own infrastructure.</h2></div><div className="d9-stack"><span>Oracle</span><span>Risk engine</span><span>Master Pool</span><span>Keeper</span><span>Indexer</span></div><button className="d9-quiet" onClick={()=>navigate("risk")}>Explore the protocol →</button></div>
  </div>
 </section>;
}
