import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import "../product-story.css";

export function Landing({active,navigate,alpha=false,live=false,hybrid=false}:{active:boolean;navigate:Navigate;alpha?:boolean;live?:boolean;hybrid?:boolean}){
 return <section id="landing" className={`view product-story${active?" show":""}`}>
  <div className="hero r4hero">
   <DotMatrix active={active} variant="hero"/>
   <div className="hero-copy">
    <div className="eyebrow"><i className="dot"/> PERPETUALS / BUILT ON SOLANA</div>
    <h1>Trade the<br/>long <span className="green">tail.</span></h1>
    <p>The next wave of memecoin markets deserves more than spot. Go long or short on graduated assets with native SOL collateral, risk-gated leverage and a protocol built for the trade.</p>
    <div className="row hero-actions"><button className="primary" data-go="trade" onClick={()=>navigate("trade")}>{alpha?"Try the Alpha":"Launch app"} <span>↗</span></button><button className="text-button" data-go="risk" onClick={()=>navigate("risk")}>Explore the protocol <span>→</span></button></div>
    <small className="story-mode">{alpha?"Public Alpha · Virtual SOL · No transactions":live?hybrid?"Private Devnet · Test SOL only · Admission required":"Devnet · Test SOL only":"Experimental protocol · Sample preview"}</small>
   </div>
   <div className="hero-annotation"><span>THE LONG TAIL, UNLOCKED</span><b>One terminal. A native stack.</b><small>From market discovery to on-chain settlement.</small></div>
  </div>
  <div className="feature-band story-proof">
   <div><span className="index">DEVNET PILOT</span><b className="green">100×</b><p>Long and short demonstrated on CLAUDIA / SOL. Eligibility is conditional.</p></div>
   <div><span className="index">WALLET-FIRST</span><b>One trade signature.</b><p>After session authentication, review and sign an exact transaction. No separate margin-funding step in the V4 pilot.</p></div>
   <div><span className="index">NATIVE INFRASTRUCTURE</span><b>Built end to end.</b><p>Authenticated prices, a risk engine, keeper and own receipt indexer.</p></div>
  </div>
  <div className="landing-editorial editorial-grid">
   <DotMatrix active={active}/>
   <div><div className="eyebrow">THE OPPORTUNITY</div><h2>Spot is only<br/><span className="green">half the market.</span></h2><p>Memecoin traders can buy and sell a wide range of tokens, but leveraged exposure is often missing. Dardo is designed to bring perpetuals to those assets without treating every pool as equally liquid or resilient.</p><button className="text-button" onClick={()=>navigate("markets")}>Explore markets →</button></div>
   <div className="editorial-stat"><div className="index">PROOF, NOT PROMISES</div><div className="huge green">4</div><p>Finalized user transactions in our private Devnet pilot: a 100× long and short, each opened and manually closed with 0.05 test SOL margin and 5 SOL notional.</p><a className="text-button" href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">View Devnet program ↗</a></div>
  </div>
  <div className="story-section"><div className="eyebrow">THE DARDO DIFFERENCE</div><h2>Not just a terminal.<br/><span className="green">The infrastructure beneath it.</span></h2><div className="story-grid">
   {[["01 / DISCOVER","Native market intelligence","Our Beta indexer verifies pool migration and swap receipts, reconstructs market history and serves cached data. Discovery is not execution eligibility."],["02 / EXECUTE","Wallet-first exposure","Choose a market, SOL margin and direction. Review risk limits and sign the approved transaction with your wallet."],["03 / BACK","Shared capital, explicit limits","The V4 Master Pool funds reserved upside under market and aggregate capacity constraints. Trader margin remains position-specific."],["04 / PROTECT","Risk-aware admission","Authenticated observations, 30s / 300s TWAP, freshness and funded capacity gate openings. The keeper is designed for eligible protective settlement."]].map(([n,t,p])=><article key={n} className="story-tile"><span className="index">{n}</span><h3>{t}</h3><p>{p}</p></article>)}
  </div><div className="story-evidence"><div><span className="index">ENGINEERING EVIDENCE</span><h3>93 / 93</h3><p>91 technical tests and 2 browser checks passed offline on the optimized Beta candidate. Historical Devnet trades are separate evidence.</p></div><button className="text-button" onClick={()=>navigate("risk")}>See how it works →</button></div></div>
  <div className="closing-cta"><DotMatrix active={active} variant="cta"/><h2>Find your next move.</h2><button className="primary" onClick={()=>navigate("trade")}>{alpha?"Try the Alpha":"Launch app"} ↗</button></div>
 </section>;
}
