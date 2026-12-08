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
  <div className="page-hero r13-clean-header"><h1>From market to<br/><span className="green">settlement.</span></h1><p>Native infrastructure. One seamless trade.</p></div>
  <Feature id="discover" tag="Why Dardo" title="The long tail deserves a market." copy="Perpetuals for the tokens you actually follow. Built on Solana, from discovery to settlement." light wide
   visual={alpha?<TokenScene markets={markets} active={active}/>:<ProtocolMovie kind="discovery" active={active}/>} action={<button className="r13-inline-link" onClick={()=>navigate("markets")}>Discover markets ↗</button>}
   detail={<Detail items={[["The problem","Long-tail spot liquidity is fragmented; price quality, collateral and execution make leveraged exposure difficult."],["Discovery","Track graduated tokens and SOL-quoted pools. Native sources include PumpSwap and supported Raydium venues. Alpha references include eligible SOL pools from external display-only providers."],["Admission","Discovery is not authorization. Beta distinguishes observable markets from configured executable markets. Price quality, liquidity and funded capacity gate execution. Alpha discovery applies a $10k reference pool liquidity filter."]]}/>}/>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Exposure, with<br/><span className="r20-accent">a risk engine behind it.</span></h2></div>
   <div className="r13-duo">
    <Feature id="leverage" tag="Leverage" title="Up to 100×." copy="Your margin sets exposure. Market eligibility sets the limit." visual={<LeverageVisual/>}
      detail={<Detail items={[["Notional","Margin multiplied by leverage determines position size. Both favorable and adverse moves affect PnL on that exposure."],["Bounds","The 100× private pilot is evidence for one admitted market, not universal availability. Position size, reserve, market and aggregate limits remain in force."],["Fees","Opening and closing fees are accounted for in review and settlement. The displayed liquidation price is an estimate under current terms."]]}/>}/>
    <Feature id="adaptive" tag="Adaptive risk" title="Qualify. Then execute." copy="Authenticated price, market exposure and capacity decide admission." visual={<ProtocolMovie kind="risk" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Market conditions","Freshness, depth, volatility and TWAP divergence determine eligibility and leverage ceilings."],["State machine","Warmup or unhealthy data prevents new exposure; restrictive modes allow only eligible risk-reducing actions. No stale-price liquidation."],["Solvency","Market and shared budgets, immutable position reserves and isolated margin bound obligations."]]}/>}/>
   </div>
  </section>
  <article id="execution" className="r13-hero-feature" data-story-reveal="">
   <div className="r13-feature-copy"><span>Wallet-first execution</span><h2>One signature.<br/><span className="r20-accent">That's the trade.</span></h2><p>Choose a market, margin and leverage. Long or short. Review and sign once after authentication.</p><button className="d9-dark-button" onClick={()=>navigate("trade")}>Explore trading ↗</button><div className="r14-technical r15-static-detail r15-wallet-detail"><Detail items={[["Native SOL","Margin is isolated per position and funded as part of the opening transaction. No separate margin deposit is required in the wallet-first flow."],["Review","The gateway prepares and verifies the exact transaction and fee constraints. Wallets retain signing authority."],["Settlement","Closing returns the authorized payout. Alpha runs the same SDK arithmetic locally, without signing or real funds."]]}/></div></div>
   <div className="r13-hero-art"><ProductVisual kind="wallet" active={active} editorial={alpha}/></div>
  </article>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Data built for<br/><span className="r20-accent">the long tail.</span></h2></div>
   <Feature id="oracle" tag="Authenticated oracle" title="Price with context." copy="Two time horizons. Ordered observations. A price the program can verify." wide
     visual={<ProtocolMovie kind="oracle" active={active} editorial={alpha}/>}
     detail={<Detail items={[["Publication","Authorized publishers verify market source identity and submit ordered observations. The program verifies the authenticated feed and sequence."],["30s / 300s TWAP","Fast and slow windows compare recent prices with longer-term context. Depth, volatility, divergence and freshness inform admission."],["Recovery","Warmup, stale and restrictive conditions can fence entries. Journaled uncertain submissions are reconciled before replacement. The private pilot has bounded authorization; sustained independent protection and source redundancy remain unverified."]]}/>}/>
   <div className="r13-duo r14-spaced">
    <Feature id="indexer" tag="Native indexer" title="Every candle starts on-chain." copy="Verified migrations and swaps become ordered market history." visual={<ProtocolMovie kind="indexer" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Provenance","Canonical migrations, supported pool layouts and CPI token transfers are decoded from finalized receipts."],["Continuity","Deduplicated events, SQLite persistence, ordered replay, cursors and OHLCV aggregation. Missing coverage remains explicit; no synthetic candles in Beta."],["Delivery","Scoped snapshots and stream updates serve the terminal from cached native data. Viewer traffic does not initiate its own upstream swap-history scan."]]}/>}/>
    <Feature id="gateway" tag="Execution gateway" title="The exact transaction." copy="Review, signed simulation and receipt reconciliation." visual={<ProtocolMovie kind="gateway" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Authorization","Wallet-side signing; gateway verifies the reviewed message, signer, instruction and network fee bounds. Altered signed messages are rejected."],["Delivery","Signed simulation, bounded submission and reconciliation of ambiguous outcomes; no blind duplicate transactions."],["Infrastructure","RPC access is centralized behind a shared governor. Prioritized reads and finite operational budgets separate execution needs from background indexing."]]}/>}/>
   </div>
  </section>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Liquidity with<br/><span className="r20-accent">a purpose.</span></h2></div>
   <Feature id="reserve" tag="Hybrid Liquidity Engine" title="One pool. Adaptive capacity." copy="Shared native SOL backing across admitted markets, with separate trader margin and position-level reserves." light wide
     visual={<ProtocolMovie kind="pool" active={active} editorial={alpha}/>} action={<button className="r13-inline-link" onClick={()=>navigate("vaults")}>Explore Pool ↗</button>}
     detail={<Detail items={[["Shared clearing","V4 tracks obligations against shared capital with market-specific and aggregate budgets. Profit capacity is reserved before entry."],["Position lifecycle","The reserve remains bound to the position. Voluntary close, liquidation or profit-cap settlement releases it and updates pool capital."],["Pool tab","Deposit virtual SOL to acquire proportional pool shares, view your liquidity and the reserve allocation, or redeem by amount when all positions are closed. Model illustrates how capital is committed and released; Pool displays the actual simulated ledger."],["Liquidity providers","LPs supply backing instead of requiring traders to fund the vault. Trader payouts can reduce share value; realized trader losses can increase it. Public V4 LP admission is not yet available."]]}/>}/>
  </section>
  <section className="r13-feature-section">
   <div className="r13-section-head"><h2>Close the loop.<br/><span className="r20-accent">On Solana.</span></h2></div>
   <div className="r13-duo">
    <Feature id="protect" tag="Keeper" title="Verify. Simulate. Protect." copy="Eligible protective actions are checked and reconciled before the next attempt." visual={<ProtocolMovie kind="keeper" active={active} editorial={alpha}/>}
      detail={<Detail items={[["Scan","Inspect eligible positions and protection targets; recheck current state and authenticated price before action."],["Execute","Simulate, journal a bounded attempt, submit the authorized transaction and reconcile its receipt."],["Recovery","Unknown outcomes block replacement until reconciled. Continuous independent operation and live V4 keeper-triggered settlement remain unverified."]]}/>}/>
    <Feature id="settlement" tag="Settlement" title="Every position has an exit." copy="Voluntary close, liquidation or a funded profit limit. Realized PnL, fees and reserve release." light
      visual={<div className="r14-settlement-cut"><span>Position lifecycle</span><strong>Realized PnL.</strong><div><b>Close</b><span>Trader-authorized exit</span></div><div><b>KO</b><span>Liquidation threshold</span></div><div><b>CAP</b><span>Funded profit limit</span></div><small>Protocol rules · No unlimited payout</small></div>}
      detail={<Detail items={[["Accounting","Program rules reconcile trader margin, realized PnL, fees and the immutable reserve. The actual outcome depends on price and terms."],["Custody","Native SOL program accounts and PDAs separate trader margin and shared backing. Alpha uses virtual SOL only."],["Evidence","Historical private Devnet manual long and short 100× cycles finalized. Optimized runtime integration and production readiness remain unverified."]]}/>}/>
   </div>
  </section>
  {alpha&&<section className="r13-feature-section r16-roadmap" aria-label="Mainnet roadmap">
   <div className="r13-section-head"><div><span className="r16-roadmap-label">MAINNET ROADMAP · PLANNED</span><h2>Built to scale.<br/><span className="r20-accent">Designed to align.</span></h2></div></div>
   <Feature id="lp-incentives" tag="Liquidity providers · Planned" title="Capital with a role." copy="External LPs fund the Master Vault and participate in its variable performance." light wide
    visual={<TokenScene markets={markets} kind="lp" active={active}/>}
    detail={<Detail items={[["Capital","The intended Mainnet model relies on committed external LP and maker capital, not mandatory trader vault deposits or assumed founder funding."],["Incentive","A proposed 50/50 split of realized trading fees between the Master Vault and treasury aligns contributors with activity. Final fees, distribution and share accounting require review; no fixed return or guaranteed yield."],["Withdrawals","Risk-adjusted net asset value, protected capacity and withdrawal queues or cooldowns are planned. LP capital remains exposed to realized losses; unreserved does not mean instantly withdrawable."]]}/>}/>
   <div className="r13-duo r14-spaced">
    <Feature id="makers" tag="Market makers · Planned" title="More ways to fill." copy="Collateralized liquidity and competitive quotes complement the shared vault." visual={<TokenScene markets={markets} kind="makers" active={active}/>}
     detail={<Detail items={[["Execution","A future RFQ layer, API and SDK would let makers provide signed collateralized quotes. Order-book style access is a planned interface, not an active matching venue."],["Hybrid routing","Eligible matched long/short exposure may use explicit funded counterparty terms; the vault backs residual exposure. Independent offsetting trades do not automatically release reserves."],["Incentives","Planned maker rewards reflect realized fees, execution quality and reduction of imbalance, subject to sustainable economics and review."]]}/>}/>
    <Feature id="funding" tag="Dynamic funding · Planned" title="Balance the market." copy="Align the cost of exposure with supply and demand." visual={<TokenScene markets={markets} kind="funding" active={active}/>}
     detail={<Detail items={[["Funding","A future zero-sum funding model, including the vault, would encourage the underrepresented side when positions become imbalanced."],["Risk","Funding, hedging, portfolio margin and an explicit ADL / insolvency waterfall require separate economic modeling, audit and implementation. No funding payments are active in Alpha."]]}/>}/>
   </div>
   <Feature id="community-pools" tag="Community pools · Planned" title="Your token. Your community." copy="A proposed way for token communities to contribute to market-specific liquidity." wide light visual={<TokenScene markets={markets} kind="community" active={active} variant={3}/>} action={<button className="r13-inline-link" onClick={()=>navigate("vaults")}>Explore contribution preview ↗</button>} detail={<Detail items={[["Contributions","Select a reference token and enter an illustrative amount in Pool. No real tokens are accepted or transferred."],["Admission","Custody, asset risk, price quality, conversion into funded SOL backing and reserve requirements need independent review before any Mainnet activation."],["Community","Contributions may help support eligible markets, but do not guarantee a listing, leverage level or rewards."]]}/>}/>
   <Feature id="dardo-token" tag="Dardo ecosystem · Planned" title="Participation, beyond a trade." copy="A future ecosystem of points, communities and separately reviewed tokenomics." wide
    visual={<TokenScene markets={markets} kind="ecosystem" active={active}/>}
    detail={<Detail items={[["Dardo Points","An anti-Sybil participation program is planned, with no rewards for losses and no guaranteed airdrop or redemption."],["Communities","Community-led market discovery and listing proposals remain independent of execution approval and risk checks. Planned token-specific contributions require a reviewed valuation, custody, conversion and reserve model; native token balances are not SOL payout backing."],["Token","An eventual DARDO token and its tokenomics may be evaluated after the hackathon. Supply, allocation, utility and launch timing are not finalized; no token is required to trade."],["Mainnet readiness","Independent security and economic audits, legal review, committed capital, operational monitoring, emergency controls and a restricted rollout come before expansion."]]}/>}/>
  </section>}
  <div className="d10-end" data-story-reveal=""><h2>Find your next move.</h2><button className="d9-primary" onClick={()=>navigate("trade")}>{alpha?"Try Alpha":"Launch app"} ↗</button></div>
  <details id="disclosures" className="d9-details"><summary>Risk &amp; disclosures</summary><div className="r23-disclosure-grid"><p>{alpha?"Simulation only. Virtual SOL; no on-chain transactions.":"Private Devnet only. Experimental, unaudited software."} Leverage amplifies losses. Profits are bounded by reserves. Liquidity-provider capital can decrease as trader payouts settle. Unavailable prices may block entry or delay settlement. 100× availability depends on market eligibility and funded capacity. No Mainnet release.</p><p>{alpha?"Reference data may come from GeckoTerminal or DEX Screener; neither authorizes execution. Replay prices and volume are illustrative.":"Native index history may be partial. Unverified values are unavailable."}</p>{diagnostics}</div><details id="payoff" className="r23-evidence"><summary>Devnet evidence</summary><div className="r23-evidence-body"><p>Historical private Devnet pilot: 100× long and short cycles with manual closes. Optimized runtime deployment and live keeper settlement remain unverified.</p><div className="d9-receipts">{receipts.map(([label,sig])=><a key={sig} href={"https://explorer.solana.com/tx/"+sig+"?cluster=devnet"} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div><a href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet" target="_blank" rel="noopener noreferrer">Devnet program ↗</a></div></details></details>

 </section>;
}
