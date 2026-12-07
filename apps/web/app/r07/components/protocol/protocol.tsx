import type {ReactNode} from "react";
import {DotMatrix} from "../brand/dot-matrix";
import type {Navigate} from "../../navigation";
import {useStoryReveal} from "../story-reveal";
import {ProductVisual} from "../product-visual";
import "../product-story.css";

const chapters=[
 {id:"discover",tag:"NATIVE INDEXER",title:"On-chain data.",accent:"Not estimates.",copy:"Verified migrations and swaps become market history.",visual:"indexer",detail:"Source revisions, token transfers and canonical order are checked. SQLite persists deduplicated events and resumable cursors. OHLCV gaps remain explicit; Alpha reference data is display-only."},
 {id:"oracle",tag:"ORACLE / RISK ENGINE",title:"Price integrity.",accent:"Then leverage.",copy:"Authenticated observations, TWAP, depth and capacity gate entry.",visual:"price",detail:"Registered publishers submit ordered observations. The risk engine checks 30s/300s TWAP, freshness, divergence, volatility, market exposure and funded capacity. Warmup or unhealthy data can block entries. Independent redundancy and continuous uptime remain unproven."},
 {id:"reserve",tag:"LIQUIDITY HYBRID ENGINE",title:"Capital with purpose.",accent:"Allocated to exposure.",copy:"Shared SOL backing. Separate margin. Adaptive reserves.",visual:"pool",detail:"V4 enforces market and aggregate reserve budgets. Gross profit is bounded by funded capacity, not guaranteed. Realized trader payouts can reduce pool capital; public V4 liquidity admission is unavailable."},
 {id:"execution",tag:"WALLET-FIRST",title:"Review. Sign.",accent:"Trade.",copy:"One trade signature after authentication. No separate deposit.",visual:"wallet",detail:"The gateway validates instruction and fee constraints, simulates and submits the exact authorized packet. Uncertain submissions are reconciled rather than blindly duplicated. Alpha is local simulation without a wallet."},
 {id:"settlement",tag:"KEEPER / SETTLEMENT",title:"Close the loop.",accent:"On Solana.",copy:"Eligible protection, realized PnL and reconciled receipts.",visual:"settle",detail:"Voluntary closes settle under program rules. The keeper verifies eligibility, simulates, journals and reconciles attempts. Live V4 keeper-triggered settlement and independent continuous protection remain unverified. The optimized runtime has not been live-soak tested."}
] as const;
const receipts=[
 ["Long · 01","5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa"],
 ["Long · 02","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs"],
 ["Short · 01","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE"],
 ["Short · 02","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE"]
] as const;

export function Protocol({active,navigate,diagnostics,alpha=false}:{active:boolean;navigate:Navigate;diagnostics?:ReactNode;alpha?:boolean}){
 useStoryReveal("risk",active);
 return <section id="risk" className={`view wide editorial-page product-story markets-editorial d10-protocol${active?" show":""}`}>
  <div className="page-hero"><DotMatrix active={active}/><h1>From market to <span className="green">settlement.</span></h1><p>Native infrastructure. One seamless trade.</p></div>
  <div className="d10-chapters">{chapters.map((c,i)=><article id={c.id} key={c.id} className={`d10-story d10-chapter d11-chapter${i%2?" d10-reverse":""}`} data-story-reveal="">
   <div className="d10-copy"><span className="d11-chapter-label">{c.tag}</span><h2>{c.title}<br/><span>{c.accent}</span></h2><p>{c.copy}</p><details className="d9-details d12-technical"><summary>Technical details</summary><p>{c.detail}</p></details>{c.id==="reserve"&&<button className="d9-quiet" onClick={()=>navigate("vaults")}>Explore Pool ↗</button>}</div>
   <ProductVisual kind={c.visual} active={active}/>
  </article>)}</div>
  <div className="d10-end" data-story-reveal=""><h2>Find your next move.</h2><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} ↗</button></div>
  <details id="disclosures" className="d9-details"><summary>Risk &amp; disclosures</summary><p>{alpha?"Simulation only. Virtual SOL; no on-chain transactions.":"Private Devnet only. Experimental, unaudited software."} Leverage amplifies losses. Profits are bounded by reserves. Liquidity-provider capital can decrease as trader payouts settle. Unavailable prices may block entry or delay settlement. 100× availability depends on market eligibility and funded capacity. No Mainnet release.</p><p>{alpha?"Market references are supplied by GeckoTerminal; they do not authorize execution. Scenario prices and volume are illustrative.":"Native index history may be partial. Unverified values are unavailable."}</p>{diagnostics}<details id="payoff"><summary>Devnet evidence</summary><p>Historical private Devnet pilot: 100× long and short cycles with manual closes. Optimized runtime deployment and live keeper settlement remain unverified.</p><div className="d9-receipts">{receipts.map(([label,sig])=><a key={sig} href={"https://explorer.solana.com/tx/"+sig+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div><a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></details></details>
 </section>;
}
