# Dardo R28 — final Alpha & submission strategy
R27 visually approved; R28 is an additive candidate, not a confirmed production deployment.

## Positioning
DARDO — Trade the wildest markets on Solana.
Up to 100×. Adaptive risk. Hybrid liquidity. Both directions.
Technical hook: **Spot liquidity exists. Perps should too.**
Dardo Trade is the trader-facing experience. Dardo Protocol is the underlying infrastructure and future integration line, not a second deployed product.

## Official submission description (English, editable)
Dardo is a perpetuals protocol built natively on Solana for emerging assets and long-tail markets.

It combines a wallet-first trading experience, adaptive risk management and a Dardo-developed Hybrid Liquidity Engine to target long and short exposure with up to 100× leverage, subject to market eligibility and funded risk limits.

Rather than building only a trading interface, we developed the underlying infrastructure: an authenticated oracle with 30-second and 300-second TWAP references, a protection and liquidation keeper, an event-driven market indexer with OHLCV generation, an execution gateway, an on-chain settlement protocol and an adaptive risk engine.

The current V4 foundation uses shared native SOL backing, isolated margin and funded per-position reserves. Our Mainnet roadmap expands the Hybrid Liquidity Engine through explicit exposure-netting orchestration, external counterparties and future dynamic spot execution and hedging. By integrating existing on-chain liquidity through authorized trades rather than assuming access to pool reserves, Dardo aims to reduce the need for isolated market-by-market liquidity bootstrapping.

Our interactive Alpha uses virtual SOL and synthetic chart history; the private Devnet pilot finalized 100× long and short lifecycles. We are continuously optimizing the infrastructure toward a progressive Mainnet release, subject to operational resilience, committed capital, and independent security and economic review.

Spot liquidity exists. Perps should too.

## Form-ready fields (adapt to actual authenticated form)
- One-liner: Perpetuals for Solana's emerging assets — up to 100×, adaptive risk, hybrid liquidity.
- Short description: A wallet-first trading experience and native protocol infrastructure for Solana's long tail, built toward more capital-efficient perpetual markets.
- Problem: Emerging assets can have active spot liquidity but lack suitable perpetual markets; fragmented capital, price coverage and risk management raise the cost of admission.
- Solution: Shared backed reserves, isolated margin, conditional leverage and an integrated oracle/indexer/gateway/keeper/on-chain settlement stack.
- Innovation: Risk-qualified market admission plus shared clearing; explicit collateralized paired-position code exists, broader netting and spot routing are active roadmap directions rather than deployed features.
- Solana contribution: Native SOL custody, finalized receipt processing, Solana wallet signing, composable future integration with spot venues and other applications.
- Technical description: See architecture and evidence manifest; do not substitute attempts for successful transactions.
- Current development status: Interactive Alpha and private Devnet 100× pilot; native Beta components and documented local tests; continuous operational hardening in progress. Alpha is not a live exchange.
- Roadmap: Protocol hardening, capital-efficient restricted Mainnet markets, external liquidity integrations, wider market admission and APIs/SDKs.
- Business model: Potential trading/execution fees and infrastructure/B2B services, net of LP incentives, funding/hedging and operating costs; no revenue claimed.
- Technical evidence: Use the current JSON manifest and dated cutoff, separate trading/oracle/protocol/keeper categories, and prior 93 Beta offline checks. No fabricated traction.

## Submission sequence
Official portal https://hackathons.solana.com/hackathons/perps-and-prediction-markets checked Dec 8: closes Dec 8 16:00 ET / 15:00 MX. Main track, one submission per team, register and include at least one GitHub/live demo/video link; edits permitted until close; disclose reused OSS. Main track does not impose public repository or specific video duration on the public rules page. Authenticated form fields still need review by owner. No pm-AMM.
1. Visual acceptance of R28 and complete offline runner; fix release blockers only.
2. Collect bounded finalized read-only evidence, review manifest and publish only sanitized counts/links; minimum historical manifest if RPC unavailable.
3. Owner approval of exact commit, promote Alpha on Vercel; verify anonymous access and consent-based waitlist, rollback if critical failures.
4. Submit a provisional entry as soon as working link and copy exist; refine materials before deadline. Never expose private operational repo or secrets.
5. Technical film priority; promotional film complementary. Separate dardo-motion-production workspace, founder reference review before final creative prompt.
6. Verify all links anonymously, record submission confirmation, stable release SHA, actual deployment and evidence cutoff; finish before noon internal target, contingency until 15:00 MX.
