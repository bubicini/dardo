import {useRef,type ReactNode} from "react";
import type {Navigate} from "../../navigation";
import {useStoryReveal} from "../story-reveal";
import {ProductVisual,ProtocolMovie} from "../product-visual";
import "../product-story.css";

const essentials=[
 {id:"discover",kind:"indexer",tag:"Native indexer",title:"Every candle starts on-chain.",copy:"Verified swaps become ordered market history.",detail:"Canonical pool migrations, CPI amounts and receipt order. SQLite stores deduplicated events and resumable cursors; history gaps remain visible."},
 {id:"oracle",kind:"oracle",tag:"Oracle",title:"Price with context.",copy:"Authenticated observations and two time horizons.",detail:"Registered publishers provide ordered observations. 30s and 300s TWAP, freshness, depth, volatility and divergence inform admission. Independent redundancy remains unproven."},
 {id:"adaptive",kind:"risk",tag:"Risk engine",title:"Leverage earned by the market.",copy:"Exposure is admitted only when price and capacity qualify.",detail:"Program and gateway enforce market and aggregate risk budgets and funded reserves. 100× is conditional, not available for every market. The pilot remains time-limited."}
] as const;
const receipts=[
 ["Long · 01","5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa"],
 ["Long · 02","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs"],
 ["Short · 01","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE"],
 ["Short · 02","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE"]
] as const;

export function Protocol({active,navigate,diagnostics,alpha=false}:{active:boolean;navigate:Navigate;diagnostics?:ReactNode;alpha?:boolean}){
 useStoryReveal("risk",active);
 const carousel=useRef<HTMLDivElement>(null);
 function slide(direction:number){
  const el=carousel.current;if(!el)return;
  const width=el.querySelector("article")?.getBoundingClientRect().width??el.clientWidth;
  el.scrollBy({left:direction*(width+16),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
 }
 return <section id="risk" className={`view wide editorial-page product-story markets-editorial d10-protocol r13-protocol${active?" show":""}`}>
  <div className="page-hero r13-clean-header"><h1>From market to<br/><span className="green">settlement.</span></h1><p>Native infrastructure. One seamless trade.</p></div>
  <article id="execution" className="r13-hero-feature" data-story-reveal="">
   <div className="r13-feature-copy"><span>Wallet-first execution</span><h2>One signature.<br/>That's the trade.</h2><p>Choose your margin and leverage. Review once, sign once after authentication.</p><button className="d9-dark-button" onClick={()=>navigate("trade")}>Explore trading ↗</button><details className="d9-details d12-technical"><summary>Under the hood</summary><p>The gateway validates fees and instructions, simulates and submits the exact authorized packet. Uncertain submissions are reconciled. Alpha is local simulation without signing.</p></details></div>
   <div className="r13-hero-art"><ProductVisual kind="wallet" active={active}/></div>
  </article>
  <section className="r13-feature-section" data-story-reveal="">
   <div className="r13-section-head"><h2>Precision at<br/>every step.</h2><div className="r13-carousel-controls"><button type="button" aria-label="Previous feature" onClick={()=>slide(-1)}>‹</button><button type="button" aria-label="Next feature" onClick={()=>slide(1)}>›</button></div></div>
   <div ref={carousel} className="r13-feature-carousel" aria-label="Protocol infrastructure features" tabIndex={0}>{essentials.map(c=><article key={c.id} id={c.id} className="r13-feature-card">
    <div className="r13-card-copy"><span>{c.tag}</span><h3>{c.title}</h3><p>{c.copy}</p></div>
    <ProtocolMovie kind={c.kind} active={active}/>
    <details className="r13-detail"><summary>Under the hood</summary><p>{c.detail}</p></details>
   </article>)}</div>
  </section>
  <section className="r13-feature-section" data-story-reveal="">
   <div className="r13-section-head"><h2>Capital. Protected<br/>by protocol rules.</h2></div>
   <div className="r13-duo">
    <article id="reserve" className="r13-feature-card r13-light-card"><div className="r13-card-copy"><span>Liquidity Hybrid Engine</span><h3>One pool. Adaptive capacity.</h3><p>Shared SOL backing. Separate margin. Reserves per position.</p><button className="r13-inline-link" onClick={()=>navigate("vaults")}>Explore Pool ↗</button></div><ProtocolMovie kind="pool" active={active}/><details className="r13-detail"><summary>Under the hood</summary><p>V4 bounds profit obligations with market and shared reserve budgets. Trader payouts can reduce pool capital; V4 public liquidity admission is unavailable.</p></details></article>
    <article id="settlement" className="r13-feature-card r13-light-card"><div className="r13-card-copy"><span>Keeper & settlement</span><h3>Close the loop.</h3><p>Eligible protection, realized PnL and reconciled receipts.</p></div><ProtocolMovie kind="keeper" active={active}/><details className="r13-detail"><summary>Under the hood</summary><p>Keeper eligibility, simulation, durable journal and receipt reconciliation. Voluntary closes settle on-chain; live V4 keeper-triggered settlement and sustained protection remain unverified.</p></details></article>
   </div>
  </section>
  <div className="d10-end" data-story-reveal=""><h2>Find your next move.</h2><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} ↗</button></div>
  <details id="disclosures" className="d9-details"><summary>Risk &amp; disclosures</summary><p>{alpha?"Simulation only. Virtual SOL; no on-chain transactions.":"Private Devnet only. Experimental, unaudited software."} Leverage amplifies losses. Profits are bounded by reserves. Liquidity-provider capital can decrease as trader payouts settle. Unavailable prices may block entry or delay settlement. 100× availability depends on market eligibility and funded capacity. No Mainnet release.</p><p>{alpha?"Reference data may come from GeckoTerminal or DEX Screener; neither authorizes execution. Replay prices and volume are illustrative.":"Native index history may be partial. Unverified values are unavailable."}</p>{diagnostics}<details id="payoff"><summary>Devnet evidence</summary><p>Historical private Devnet pilot: 100× long and short cycles with manual closes. Optimized runtime deployment and live keeper settlement remain unverified.</p><div className="d9-receipts">{receipts.map(([label,sig])=><a key={sig} href={"https://explorer.solana.com/tx/"+sig+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div><a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></details></details>
 </section>;
}
