import type {ReactNode} from "react";
import type {PreviewMarket} from "../../preview/fixtures";
import {TokenScene} from "../alpha-editorial";
import type {Navigate} from "../../navigation";
import {ProductVisual,ProtocolMovie,LeverageVisual} from "../product-visual";
import {useStoryReveal} from "../story-reveal";
import "../product-story.css";

const receipts=[
 ["Long · 01","5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa"],
 ["Long · 02","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs"],
 ["Short · 01","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE"],
 ["Short · 02","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE"]
] as const;


type FeatureProps={id:string;tag:string;title:string;copy:string;visual:ReactNode;detail:ReactNode;light?:boolean;wide?:boolean;action?:ReactNode};
function Accent({title}:{title:string}){const split=title.trim().lastIndexOf(" ");return split<0?<span className="r20-accent">{title}</span>:<>{title.slice(0,split+1)}<span className="r20-accent">{title.slice(split+1)}</span></>;}
function Feature({id,tag,title,copy,visual,detail,light=false,wide=false,action}:FeatureProps){
 return <article id={id} className={`r13-feature-card r14-feature${light?" r13-light-card":""}${wide?" r14-wide":""}`} data-story-reveal="">
  <div className="r13-card-copy"><span>{tag}</span><h3><Accent title={title}/></h3><p>{copy}</p>{action}{wide&&<div className="r13-detail r14-technical r15-static-detail">{detail}</div>}</div><div className="r14-product-cut">{visual}</div>{!wide&&<div className="r13-detail r14-technical r15-static-detail">{detail}</div>}
 </article>;
}
function Detail({items}:{items:readonly [string,string][]}){
 return <>{items.map(([title,body])=><p key={title}><b>{title}.</b> {body}</p>)}</>;
}
export function Protocol({active,navigate,diagnostics,alpha=false,markets=[]}:{active:boolean;navigate:Navigate;diagnostics?:ReactNode;alpha?:boolean;markets?:readonly PreviewMarket[]}){
 useStoryReveal("risk",active);
 return <section id="risk" className={`view wide editorial-page product-story markets-editorial d10-protocol r13-protocol r14-protocol${active?" show":""}`}>
  <div className="page-hero r13-clean-header"><h1>From market to<br/><span className="green">settlement.</span></h1><p>From discovery and risk checks to funded settlement.</p></div>
  <Feature id="discover" tag="Why Dardo" title="The long tail deserves a market." copy="Solana perpetuals designed for the memecoins you actually follow." light wide
   visual={alpha?<TokenScene markets={markets} active={active}/>:<ProtocolMovie kind="discovery" active={active}/>} action={<button className="r13-inline-link" onClick={()=>navigate("markets")}>Discover markets ↗</button>}
   detail={<Detail items={[["The problem","Memecoin traders can access spot markets, but reliable leveraged exposure needs price integrity and funded payouts."],["Discovery","Alpha browses SOL-quoted market references from GeckoTerminal and DEX Screener. Our native Beta discovery and receipt decoder target graduated tokens on PumpSwap and supported Raydium venues."],["Admission","A $10k reference liquidity floor filters Alpha discovery. Beta admits configured markets separately, based on price integrity and funded capacity; browsing a token does not authorize execution."]]}/>}/>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Exposure, with<br/><span className="r20-accent">a risk engine behind it.</span></h2></div>
   <div className="r13-duo">
    <Feature id="leverage" tag="Leverage" title="Up to 100×." copy="Your margin sets exposure. Market eligibility sets the limit." visual={<LeverageVisual/>}
      detail={<Detail items={[["Notional","Margin multiplied by leverage determines position size. Both favorable and adverse moves affect PnL on that exposure."],["Bounds","The private pilot finalized 100× long and short cycles. Leverage adapts to market conditions, funded reserves and exposure limits."],["Fees","Opening and closing fees are accounted for in review and settlement. The displayed liquidation price is an estimate under current terms."]]}/>}/>
    <Feature id="adaptive" tag="Adaptive risk" title="Qualify. Then execute." copy="Authenticated price, market exposure and capacity decide admission." visual={<ProtocolMovie kind="risk" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Market conditions","Freshness, depth, volatility and TWAP divergence determine eligibility and leverage ceilings."],["Adaptive protection","The engine continuously evaluates price integrity and exposure, adapting eligible actions to market conditions. Protective settlement uses authenticated, valid prices."],["Solvency","Market and shared budgets, immutable position reserves and isolated margin bound obligations."]]}/>}/>
   </div>
  </section>
  <article id="execution" className="r13-hero-feature" data-story-reveal="">
   <div className="r13-feature-copy"><span>Wallet-first execution</span><h2>One signature.<br/><span className="r20-accent">That's the trade.</span></h2><p>In the private Devnet flow, choose a market, margin and leverage, review, then sign the opening transaction once after authentication.</p><button className="d9-dark-button" onClick={()=>navigate("trade")}>Explore trading ↗</button><div className="r14-technical r15-static-detail r15-wallet-detail"><Detail items={[["Native SOL","Margin is isolated per position and funded as part of the opening transaction. No separate margin deposit is required in the wallet-first flow."],["Review","The gateway prepares and verifies the exact transaction and fee constraints. Wallets retain signing authority."],["Settlement","Alpha lets you experience this lifecycle with virtual SOL and the protocol SDK, without a wallet or blockchain transaction."]]}/></div></div>
   <div className="r13-hero-art"><ProductVisual kind="wallet" active={active} editorial={alpha}/></div>
  </article>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Data built for<br/><span className="r20-accent">the long tail.</span></h2></div>
   <Feature id="oracle" tag="Authenticated oracle" title="Price with context." copy="Two time horizons. Ordered observations. A price the program can verify." wide
     visual={<ProtocolMovie kind="oracle" active={active} editorial={alpha}/>}
     detail={<Detail items={[["Publication","Authorized publishers verify market source identity and submit ordered observations. The program verifies the authenticated feed and sequence."],["30s / 300s TWAP","Fast and slow windows compare recent prices with longer-term context. Depth, volatility, divergence and freshness inform admission."],["Recovery","Ordered observations and reconciliation protect price continuity. We are optimizing the oracle for continuous operation and broader source coverage."]]}/>}/>
   <div className="r13-duo r14-spaced">
    <Feature id="indexer" tag="Native indexer" title="From receipts to candles." copy="Verified migrations and swaps become ordered market history." visual={<ProtocolMovie kind="indexer" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Provenance","Canonical migrations, supported pool layouts and CPI token transfers are decoded from finalized receipts."],["Continuity","Deduplicated events, SQLite persistence, ordered replay, cursors and OHLCV aggregation are implemented in Beta. Coverage gaps remain explicit; Alpha instead uses a separate synthetic replay."],["Delivery","Scoped snapshots and stream updates serve the terminal from cached native data. Viewer traffic does not initiate its own upstream swap-history scan."]]}/>}/>
    <Feature id="gateway" tag="Execution gateway" title="The exact transaction." copy="Review, signed simulation and receipt reconciliation." visual={<ProtocolMovie kind="gateway" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Authorization","Wallet-side signing; gateway verifies the reviewed message, signer, instruction and network fee bounds. Altered signed messages are rejected."],["Delivery","Signed simulation, bounded submission and reconciliation of ambiguous outcomes; no blind duplicate transactions."],["Infrastructure","A shared RPC governor prioritizes execution and protection over background indexing. Cached market snapshots reduce repeated upstream reads."]]}/>}/>
   </div>
  </section>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Liquidity with<br/><span className="r20-accent">a purpose.</span></h2></div>
   <Feature id="reserve" tag="Hybrid Liquidity Engine" title="One pool. Adaptive capacity." copy="Shared SOL backing with isolated trader margin and funded position reserves." light wide
     visual={<ProtocolMovie kind="pool" active={active} editorial={alpha}/>} action={<button className="r13-inline-link" onClick={()=>navigate("vaults")}>Explore Pool ↗</button>}
     detail={<Detail items={[["Shared clearing","V4 tracks obligations against shared capital with market-specific and aggregate budgets. Profit capacity is reserved before entry."],["Position lifecycle","The reserve remains bound to the position. Voluntary close, liquidation or profit-cap settlement releases it and updates pool capital."],["Pool tab","Alpha lets you add virtual SOL for proportional shares, track reserved capital and withdraw when all positions are closed. Model explains the flow; Pool shows the simulated ledger."],["Liquidity providers","LP capital backs eligible payouts without a separate trader deposit. Share value varies with realized results; public LP admission is on the Mainnet roadmap."]]}/>}/>
  </section>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Close the loop.<br/><span className="r20-accent">On Solana.</span></h2></div>
   <div className="r13-duo">
    <Feature id="protect" tag="Keeper" title="Verify. Simulate. Protect." copy="Eligible protective actions are checked and reconciled before the next attempt." visual={<ProtocolMovie kind="keeper" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Scan","Inspect eligible positions and protection targets; recheck current state and authenticated price before action."],["Execute","Simulate, journal a bounded attempt, submit the authorized transaction and reconcile its receipt."],["Recovery","Unknown outcomes block replacement until reconciled. Keeper-triggered liquidation and recovery were exercised in LiteSVM; we are currently working on continuous Devnet protection."]]}/>}/>
    <Feature id="settlement" tag="Settlement" title="Every position has an exit." copy="Voluntary close, liquidation or a funded profit limit. Realized PnL, fees and reserve release." light
      visual={<div className="r14-settlement-cut"><span>Position lifecycle</span><strong>Realized PnL.</strong><div><b>Close</b><span>Trader-authorized exit</span></div><div><b>KO</b><span>Liquidation threshold</span></div><div><b>CAP</b><span>Funded profit limit</span></div><small>Adaptive payouts · Funded reserves</small></div>}
      detail={<Detail items={[["Accounting","Program rules reconcile trader margin, realized PnL, fees and the immutable reserve. The actual outcome depends on price and terms."],["Custody","Native SOL program accounts and PDAs separate trader margin and shared backing. Alpha uses virtual SOL only."],["Evidence","Private Devnet validated manual 100× opens and closes. Alpha also demonstrates automatic liquidation and funded profit-limit settlement. See Development & Devnet evidence below."]]}/>}/>
   </div>
  </section>
  {alpha&&<section className="r13-feature-section r16-roadmap" aria-label="Mainnet roadmap">
   <div className="r13-section-head"><div><span className="r16-roadmap-label">MAINNET ROADMAP · PLANNED</span><h2>Built to scale.<br/><span className="r20-accent">Designed to align.</span></h2></div></div>
   <Feature id="lp-incentives" tag="Liquidity providers · Planned" title="Capital with a role." copy="Planned external LP capital backs the Master Pool and participates in its variable performance." light wide
    visual={<TokenScene markets={markets} kind="lp" active={active}/>}
    detail={<Detail items={[["Capital","The intended Mainnet model relies on committed external LP and maker capital, not mandatory trader vault deposits or assumed founder funding."],["Incentive","We are designing a fee-sharing model that allocates part of realized trading fees to the Master Pool, traders, liquidity providers, market makers and the Dardo treasury. Distribution rules and proportions are in development; returns are variable."],["Withdrawals","Risk-adjusted net asset value, protected capacity and withdrawal queues or cooldowns are planned. LP capital remains exposed to realized losses; unreserved does not mean instantly withdrawable."]]}/>}/>
   <div className="r13-duo r14-spaced">
    <Feature id="makers" tag="Market makers · Planned" title="More ways to fill." copy="Collateralized liquidity and competitive quotes complement the shared vault." visual={<TokenScene markets={markets} kind="makers" active={active}/>}
     detail={<Detail items={[["Execution","A future RFQ layer, API and SDK would let makers provide signed collateralized quotes. Order-book style access is a planned interface, not an active matching venue."],["Hybrid routing","Eligible matched long/short exposure may use explicit funded counterparty terms; the vault backs residual exposure. Independent offsetting trades do not automatically release reserves."],["Incentives","Planned maker rewards reflect realized fees, execution quality and reduction of imbalance, subject to sustainable economics and review."]]}/>}/>
    <Feature id="funding" tag="Dynamic funding · Planned" title="Balance the market." copy="Align the cost of exposure with supply and demand." visual={<TokenScene markets={markets} kind="funding" active={active}/>}
     detail={<Detail items={[["Funding","A future zero-sum funding model, including the vault, would encourage the underrepresented side when positions become imbalanced."],["Risk","We are designing dynamic funding, hedging, portfolio margin and a defined loss-allocation framework to balance exposure and protect shared capital. Economic modeling and security validation guide this development."]]}/>}/>
   </div>
   <Feature id="community-pools" tag="Community pools · Planned" title="Your token. Your community." copy="A proposed way for token communities to contribute to market-specific liquidity." wide light visual={<TokenScene markets={markets} kind="community" active={active} variant={3}/>} action={<button className="r13-inline-link" onClick={()=>navigate("vaults")}>Explore contribution preview ↗</button>} detail={<Detail items={[["Contributions","Select a reference token and enter an illustrative amount in Pool. No real tokens are accepted or transferred."],["Admission","We are developing a framework for token custody, asset valuation and risk-adjusted conversion into SOL backing, with reserve requirements governing eligible capacity."],["Community","Contributions may help support eligible markets, but do not guarantee a listing, leverage level or rewards."]]}/>}/>
   <Feature id="dardo-token" tag="Dardo ecosystem · Planned" title="Participation, beyond a trade." copy="Planned points, community participation and a potential DARDO token." wide
    visual={<TokenScene markets={markets} kind="ecosystem" active={active}/>}
    detail={<Detail items={[["Dardo Points","A planned anti-Sybil participation program recognizes eligible ecosystem activity, with no guaranteed airdrop or redemption."],["Communities","Community-led discovery and listing proposals remain subject to independent risk and execution approval."],["Token","We are designing a potential DARDO token and its ecosystem utility. Supply, allocation and launch timing are not finalized; no token is required to trade."],["Mainnet readiness","Independent security and economic audits, committed capital, operational monitoring, emergency controls and a restricted rollout come before expansion."]]}/>}/>
  </section>}
  <div className="d10-end" data-story-reveal=""><h2>Find your next move.</h2><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} ↗</button></div>
  <details id="disclosures" className="d9-details r24-disclosures"><summary>Risk &amp; disclosures</summary><div className="r24-disclosure-copy"><p>{alpha?"Alpha is a browser simulation with virtual SOL. Chart prices, volume and estimated capitalization are illustrative, not authenticated execution data. No wallet signing, custody or blockchain trades take place in Alpha.":"Private Devnet only. Native history can have explicit coverage gaps."}</p><p>Leverage amplifies losses. Payouts are bounded by funded reserves; LP capital can decline. Unavailable or stale prices can prevent entry or delay settlement. 100× is conditional on market admission and risk limits.</p>{diagnostics}</div></details>
  <details id="payoff" className="d9-details r24-development"><summary>Development &amp; Devnet evidence</summary><div className="r24-development-body">
   <p className="r24-evidence-intro">From compiled protocol tests to finalized wallet transactions, Dardo is building the infrastructure required for long-tail perpetuals on Solana. All Dardo-specific development presented here was built during the hackathon window, using existing open-source tools and infrastructure.</p>
   <div className="r24-evidence-metrics"><div><strong>100×</strong><span>Private Devnet pilot</span></div><div><strong>{receipts.length}</strong><span>Verified Devnet trading transactions to date</span></div><div><strong>93</strong><span>Beta offline checks passed</span></div></div>
   <p><b>Protocol V4.</b> Compiled Solana program, native SOL custody, isolated margin, shared clearing and per-position profit reserves. The LiteSVM R4A checkpoint tested 100× long and short execution, keeper liquidation and restart reconciliation with synthetic inputs.</p>
   <p><b>Private Devnet.</b> A 100× long and a 100× short were opened and manually closed in the private pilot. The verified trading transaction count reflects all four user signatures documented to date; each was re-read as FINALIZED_OK in the stopped-runtime recovery check. Oracle and administrative submissions are tracked separately and are not included in this trading total. The final reconciliation recorded no open positions, locked reserves or unresolved submissions.</p>
   <div className="r24-receipt-row"><div className="d9-receipts">{receipts.map(([label,sig])=><a key={sig} href={"https://explorer.solana.com/tx/"+sig+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div><a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></div>
   <p><b>Native infrastructure.</b> Authenticated ordered price observations, 30s/300s TWAP, risk admission, wallet-first gateway, bounded keeper attempts and receipt reconciliation are implemented. The native indexer decodes supported pool swaps into persisted per-mint events and OHLCV, with explicit coverage gaps and shared RPC budgets.</p>
   <p><b>Tools &amp; infrastructure.</b> Rust and Anchor for the Solana program; Solana CLI/Agave and LiteSVM for deployment and execution tests; Helius RPC and WebSocket for chain reads, price ingestion, transaction simulation and submission; Phantom and Solflare for wallet testing. PumpSwap and Raydium are reference venues for supported market discovery and swap decoding. Next.js, TypeScript, React and Lightweight Charts power the terminal; SQLite persists native indexer events. GitHub and Codespaces supported source control and development; Vercel is the web release platform and Supabase stores consent-based Alpha waitlist registrations. Playwright validates browser flows.</p>
   <p><b>Beta validation.</b> The P0E checkpoint passed 35 focused tests, 56 regression tests and two desktop/mobile browser tests, plus TypeScript and production build. These were offline checks, not live uptime or network throughput benchmarks.</p>
   <p><b>Alpha today.</b> Explore real reference markets, simulated 1–100× long/short positions, entry and PnL tracking, automatic exits, persistent history, virtual LP shares and token-specific contribution previews. The waitlist accepts real registrations independently of the simulation.</p>
   <p><b>Active development.</b> We are improving sustained oracle and keeper operation, native historical coverage, operational monitoring and capital efficiency before a restricted Mainnet rollout. Maker routing, dynamic funding, community-backed liquidity and the DARDO ecosystem are planned; security and economic review precede activation.</p>
  </div></details>

 </section>;
}
