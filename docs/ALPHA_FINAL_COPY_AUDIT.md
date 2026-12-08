# Dardo Alpha R24 — final copy and submission audit
Reviewed Alpha UI at parent 12874b5 and the continuity record (including exact private Devnet a373536 recovery, R4A 7e278ea and Beta P0E 9040401). This is a source/editorial audit, not a new on-chain or browser validation.

## Product story
Positioning: wallet-first long-tail Solana perpetuals, conditional leverage and funded risk. Avoid “100× on every token”, “unlimited profit”, “live” or “fully decentralized” where the demo is browser-only or relies on authorized publishers.
- Landing: real discovery before leverage, hero identifies virtual SOL, wallet-first is a demonstrated private pilot flow rather than public Alpha signing. One CTA per narrative purpose.
- Markets: reference metrics are provider data, not oracle admission or executable depth; simulation leverage clearly labeled. Discovery liquidity floor $10K, editorial card range $500K–$15M. No implication all trending assets are memecoins or are executable in V4.
- Trade: virtual SOL and SDK arithmetic; net estimated UPNL includes fees, percent is return on isolated margin, not token-price change. Estimated chart USD cap uses fixed reference ratio; history is synthetic, not native market history. New sessions use 5 SOL, existing sessions persist. Distinct from real private pilot.
- Pool: Master Pool is UI name for shared SOL backing (not separate trader funding); virtual LP shares and reserves follow the simulated ledger. Community contributions are local per-mint previews and not SOL payout backing. Proposed fee split is not implemented incentive or promised yield.
- How it works: authenticated oracle, native indexer, risk engine, gateway, keeper, custody, settlement are different components. Explicit Alpha/Beta boundary, conditional leverage, bounded payout, partial history, publisher authorization. Technical evidence separate from risk disclosures.
- Roadmap: RFQ/makers, dynamic funding, token-specific liquidity, Dardo Points and potential DARDO token are planned, not launched. No promised returns, allocation, airdrop, universal listings or leverage. Security/economic/legal review and committed capital precede Mainnet.
- Waitlist: real consent-based database, not trading account. Local record verified; production environment variables exist but deployed R24 endpoint still needs test. No email delivery claim.

## Evidence worth foregrounding in submission
1. Actual 100× private Devnet CLAUDIA long and short open/close (four finalized user receipts, final flat reconciliation). See exact transaction links in protocol and docs/BETA_DEVNET_EVIDENCE.md on Beta.
2. Compiled V4 LiteSVM execution at R4A with synthetic inputs, including keeper liquidation/restart reconciliation. Not four additional Devnet transactions.
3. Beta P0E 9040401: 35 focused + 56 regression + 2 browser checks = 93, typecheck/build passed. Not evidence latest Alpha passed.
4. Risk engine pre-reserves funded payout capacity; isolated margin, market/aggregate limits, stale-price fencing and authenticated ordered TWAP. Distinguish shared clearing from planned maker matching.
5. Native per-mint receipt indexer with SQLite, coverage flags, cached delivery and shared governor. No claims of complete history or production-scale benchmark.
6. Public Alpha end-to-end product experience: real reference discovery, synthetic tape, long/short and settlement, virtual LP shares, community preview, persistent history and real waitlist.

## Release blockers and submission assets
- Run exact R24 grouped offline acceptance, desktop/mobile visual and lifecycle smoke. Do not present prior checkpoints as new acceptance.
- Verify production Vercel build, anonymous access, actual waitlist POST with authorized test address and data-retention/privacy contact; keep secret server-only. No private endpoints or operational credentials exposed.
- Capture fresh Alpha demo and authentic historical Devnet evidence separately; include four Explorer links and exact source/test checkpoints in README/pitch.
- Prepare one concise architecture diagram showing discovery/indexer vs authenticated oracle and execution, then wallet/gateway → risk/reserve → settlement; maker/funding planned.
- Describe next work positively but concretely: sustained oracle/keeper operations, native history coverage, audit and restricted launch. Do not claim ongoing live independent protection or full coverage.
- No new contract upgrade, funding, live trading or broad feature expansion needed for submission. Owner approval required for public release and submission.


## R25 editorial amendments
Pilot narrative no longer names the individual market in user-facing explanations; exact receipt links and underlying technical record remain intact. Fee distribution is now a planned multi-party model, not a fixed 50/50 split; no distribution implementation or fixed rewards are asserted. Risk copy retains Alpha simulation and funded limits; source attribution remains in discovery, not repeated in disclosures. Hackathon-window statement refers to Dardo-specific work and existing OSS/tools, based on the founder's account; confirm provenance before submission. No new technical acceptance implied.


## R26 submission freeze candidate
New second intervals are synthetic and share the simulated price stream; one-second cadence, 60 minutes of one-second history, existing five-day minute history. Infrastructure attribution explicitly identifies Helius and the development/test/web/data stack without endorsement. Confirm each attribution against source and keep planned integrations distinct. Official main-track submission requires registration and at least one GitHub/live demo/video link, one submission per team, and disclosure of reused open source. Target all three links; public code should be sanitized or judge-accessible only after explicit owner approval. No claim of current Alpha acceptance or mainnet readiness.


## R27 evidence wording
The four count is the verified Devnet **trading transaction** count to date, computed from the displayed receipts, not a count of all oracle/governance/deployment activity. No new finalized transactions have been verified in this turn. If total protocol activity is desired, obtain a deduplicated finalized-success receipt audit with a cutoff and separate transaction categories before changing the figure. Seeded community values are virtual starting examples, not real deposits or traction.
