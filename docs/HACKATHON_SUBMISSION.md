# Dardo — hackathon submission working draft

Status: December 6, 2026. Offline Beta candidate accepted. One product, one submission. Editable draft for owner approval; not yet submitted. Main track: perpetuals, with integrated trading and infrastructure. Public Alpha and private Beta are separate demonstrations of the same product.

## Submission copy (English)

**Dardo — Trade the long tail.**

Dardo is a Solana-native perpetuals protocol and trading terminal designed for the long tail of crypto assets, beginning with graduated memecoins. Spot traders have broad access to these markets, but leveraged long and short exposure is often unavailable.

Dardo brings together a native SOL collateral and settlement engine, a wallet-first trading interface, and its own authenticated price publisher, risk checks, keeper and market-data indexer. Instead of assuming every token can support the same leverage, the protocol gates new exposure according to price integrity, market conditions and funded capacity.

Try our public Alpha to explore the interface and simulated perpetual positions without a wallet. In our private Devnet Beta, we completed and reconciled both a long and a short at 100x on CLAUDIA/SOL, with 0.05 test SOL margin and 5 SOL notional per position. All four user transactions reached finalized success. The current pilot has bounded payouts and is not a Mainnet or unrestricted multi-market trading release.

Solana lets us couple rapid wallet-signed transactions with program-enforced custody, risk checks and settlement. Helius supplies blockchain RPC access for our authenticated publisher and native receipt indexer; Solflare was used for the successful Devnet trading cycles.

Our optimized Beta source passed 91 offline technical tests, desktop and mobile browser checks, TypeScript validation and a production build. The browser checks use synthetic market data; they do not represent new on-chain trades. The four finalized Devnet receipts are separate evidence from the earlier private pilot.

**Public interactive demo:** https://dardo-alpha.vercel.app


## S1 — Submission fields (proposed, English; adapt to actual form)

**Project name:** Dardo

**Tagline:** Trade the long tail.

**Short description:** Solana-native perpetuals for graduated memecoins, combining a wallet-first trading terminal, authenticated prices, native SOL settlement and risk-gated leverage up to 100x in our Devnet pilot.

**Project description (copy-ready):**

Memecoin traders can access thousands of spot markets, but the same long-tail assets often lack usable perpetual markets. Dardo is built for those traders: one terminal to go long or short, with a wallet-first flow and no separate exchange account.

Our Solana-native protocol combines native SOL collateral and settlement, authenticated prices, funded risk limits, a keeper and a native blockchain receipt indexer. The execution path evaluates price integrity and capacity before accepting new exposure rather than offering the same leverage indiscriminately across markets.

During the hackathon, we built and tested a public interactive Alpha and a private Devnet Beta. The Alpha lets anyone explore simulated positions without a wallet. In the private pilot, we opened and manually closed a long and a short at 100x on CLAUDIA/SOL, each with 0.05 test SOL margin and 5 SOL notional. Four user transactions finalized successfully according to our stopped-runtime reconciliation. Our optimized Beta source subsequently passed 91 offline technical tests, two browser tests, TypeScript validation and a production build.

Dardo uses Solana for program-enforced collateral accounting, admission and settlement. Helius provides blockchain RPC access, and Solflare was used for the demonstrated Devnet trades. We build on open-source components including Anchor, Solana SDKs, React, Next.js and Lightweight Charts; the Dardo protocol, application and integration work described here was developed for this hackathon.

Try the public Alpha: https://dardo-alpha.vercel.app. The Alpha is a simulation; the Beta trades are separate Devnet evidence. The pilot is bounded and not an audited Mainnet release.

**Main track:** Perps and Prediction Markets — perpetuals. No pm-AMM bounty claim.

**Demo link:** https://dardo-alpha.vercel.app

**Video link:** Pending owner recording/upload.

**Repository link:** Pending owner decision; existing repo is private. Official main track requires at least one of demo/video/GitHub, not all three. Do not include an inaccessible repository as the only link.

**Supporting public evidence:** The four Solana Explorer receipt links below and program link. Use cycle labels, not inferred instruction labels for the short receipts. Do not publish private source, logs, authorizations or private endpoints.

## S1 — Release/access verification (Dec 6)

- Official event page rechecked: submission closes Tue Dec 8 at 16:00 ET (15:00 Mexico City); judging through Dec 15; main track $50,000; one submission per team; at least one GitHub/live demo/video link; edits allowed until deadline. Disclose open-source components. Source: https://hackathons.solana.com/hackathons/perps-and-prediction-markets
- Vercel production deployment metadata for dardo-alpha.vercel.app: READY, branch release/hackathon-alpha, SHA 2115df3fb12ad5702b99bb4dfc3b17c5eb34fb1d, production alias assigned. Project password protection disabled; SSO protection configured for previews. Anonymous page rendering/interactive test could not be verified from assistant web access; owner incognito smoke still required before submission. No redeploy or access setting change.
- Beta offline source freeze: 90404013f56cf1fe2edea7fb9df1c25fd4fc54c2, 93/93 tests, separate historical Devnet evidence. README updated on private Beta branch, not Alpha/main.
- Remaining delivery decisions: select authentic historic Beta assets, record/edit English demo, verify anonymous playback, review exact submission form and submit once under owner control. No new live trade required. No publication of private repository authorized.

## What was built

| Layer | Implemented | Current boundary |
|---|---|---|
| Trading terminal | R07 interface, market selection, wallet-first review, long/short, position close, receipts; scoped market cache and responsive offline smoke checks | Public Alpha is simulation; Beta owner allowlist and bounded lease; no new live execution validation of optimized code |
| Protocol | Rust/Anchor SBF, SOL accounting, bounded profit reserves, admission and settlement | V4 pilot, not audited for Mainnet; one trading-enabled market demonstrated |
| Oracle and keeper | Authenticated ordered observations, fast/slow TWAP, readiness gating, exact-packet recovery, durable reconciliation and deterministic supervision tests | Warmup, freshness and risk gates can suspend entries; independent protective lifecycle and permanent availability not established |
| Indexer | Native verified-receipt ingestion, SQLite candles and resumable cursors, shared RPC accounting, bounded receipt prefetch and offline parity checks | Beta cached during pilot; partial historical coverage; enhanced history RPC not activated; network-scale performance not measured |

### Architecture / how it works

```mermaid
flowchart TD
  M[Solana Mainnet pools] --> H[Helius RPC]
  H --> O[Dardo price publisher]
  H --> I[Dardo receipt indexer]
  O --> F[Authenticated Devnet PriceFeed]
  I --> C[SQLite and cached OHLCV]
  C --> T[R07 terminal]
  F --> R[On-chain risk and settlement]
  T --> G[Private review gateway]
  G --> W[Owner wallet signature]
  W --> G
  G --> R
  K[Keeper] --> R
  R --> V[Program-controlled SOL accounting]
  R --> T
```

1. The indexer and price publisher observe blockchain data through reviewed source checks. Display data is not execution authorization.
2. The publisher submits authenticated, ordered price observations; on-chain freshness, coverage and risk checks determine admission.
3. The trader selects an eligible market, margin, direction and leverage. The gateway reviews a bounded transaction; the wallet signs it.
4. The program validates the instruction and funded risk limits, opens exposure and records the accounting. Voluntary close or eligible protective settlement releases exposure and reconciles reserves. The keeper is designed for eligible protective settlement; do not claim a live V4 keeper liquidation from the four owner receipts.
5. The gateway reconciles the signed transaction against chain receipts. A missing or stale price does not authorize new exposure.

The Alpha is a separate browser SDK simulation, with virtual SOL and optional public reference data (including GeckoTerminal); that reference service is not part of Beta execution or the Beta native chart. Alpha is frozen.

## Evidence

- Optimized Beta offline acceptance: [9040401](https://github.com/bubicini/dardo/commit/90404013f56cf1fe2edea7fb9df1c25fd4fc54c2), owner Mac Node22.23.5/pnpm10.33.0, 35 focused + 56 regression + 2 synthetic Chromium tests passed; typecheck/build passed. No optimized runtime deployment implied. [Optimization and acceptance record](BETA_OPTIMIZATION_PLAN.md).

- Public Alpha accepted visual revision: [2115df3](https://github.com/bubicini/dardo/commit/2115df3fb12ad5702b99bb4dfc3b17c5eb34fb1d).
- Compiled-program local 100x evidence: [R4A](https://github.com/bubicini/dardo/commit/7e278ea311206d0eeac5f42b3bfcd2aeab106cf3); LiteSVM synthetic-price tests, not Devnet trades.
- [Devnet program](https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet).
- Beta LONG cycle execution checkpoint: [9a0f408](https://github.com/bubicini/dardo/commit/9a0f4080bb720226a64148c0e0f52dad434d80dc).
- Beta SHORT cycle runtime checkpoint: [a373536](https://github.com/bubicini/dardo/commit/a373536c83cbd7bc0570ff5d4d2ea32590e1e0c9). Temporary reference chart subsequently removed in 7b1d139.
- [Detailed reconciled Devnet evidence](BETA_DEVNET_EVIDENCE.md). Owner logs contain RPC-checked finalized receipts; external Explorer instruction decoding remains pending.

| Cycle | Finalized slot | Receipt |
|---|---:|---|
| Long | 530261008 | [Explorer](https://explorer.solana.com/tx/5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa?cluster=devnet) |
| Long | 530261098 | [Explorer](https://explorer.solana.com/tx/4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs?cluster=devnet) |
| Short | 530268301 | [Explorer](https://explorer.solana.com/tx/5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE?cluster=devnet) |
| Short | 530268525 | [Explorer](https://explorer.solana.com/tx/njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE?cluster=devnet) |

Stopped reconciliation: 51.005898968 test SOL shared capital, zero open positions, orders, pairs, locked/reserved exposure or unresolved journal rows. Do not describe this as market traction or production revenue. Do not infer realized trader PnL.

## Submission checklist

- Public Alpha link and truthful project description.
- Publicly accessible demo recording with explicit Alpha simulation / Beta Devnet labels.
- Evidence links (four receipts and program).
- README / architecture / reproducibility instructions reviewed by owner.
- Repository access decision: current repository private; do not publish its history or operational material without a dedicated review and owner permission. Official main track accepts a demo or video link; do not assume a public repo is mandatory for this track.
- Official deadline December 8, 2026, 16:00 ET / 15:00 Mexico City. Internal target December 7 initial submission, December 8 noon final check. Source: https://hackathons.solana.com/hackathons/perps-and-prediction-markets
- No submission, visibility change, or new live session authorized by this document.

See [demo and verification runbook](HACKATHON_DEMO_RUNBOOK.md).
