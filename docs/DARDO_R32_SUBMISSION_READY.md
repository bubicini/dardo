# Dardo R32 — submission-ready copy
Supersedes preliminary R28 submission language under founder's R28 Master Continuity & Execution Prompt (received 8 Dec). R32 production is frozen at af8544fc7055864ce45130666775dd5828129c64, descendant of R27 c8685a12f6799d739ade09d66f3d03380eb57dd6 (23 commits ahead, zero behind). Owner accepted public smoke. Main Track only. Public demo https://dardo-alpha.vercel.app/. Keep operational repository private. No submission performed; authenticated form requires founder sign-in.

## Brand / product
DARDO — Trade the wildest markets on Solana.
Up to 100×. Adaptive risk. Hybrid liquidity. Both directions.
Spot liquidity exists. Perps should too.
Dardo Trade is the trader-facing terminal; Dardo Protocol is the underlying infrastructure and future integration line, not a second deployed product.

## Project name
Dardo

## One-liner
Capital-efficient perpetuals infrastructure for Solana's emerging assets.

## Short description
Dardo combines wallet-first perpetual trading, adaptive risk and hybrid liquidity to bring risk-qualified long and short markets to Solana's emerging assets.

## Project description
Dardo is a perpetuals protocol built natively on Solana for emerging assets and long-tail markets.

It combines a wallet-first trading experience, adaptive risk management and a proprietary Hybrid Liquidity Engine to enable long and short exposure with up to 100× leverage, subject to market eligibility and funded risk limits.

**Spot liquidity exists. Perps should too.**

While Solana continuously creates new spot markets, launching sustainable perpetual markets requires reliable pricing, execution infrastructure, sophisticated risk management and funded capital.

Rather than building only a trading interface, we developed the underlying protocol infrastructure:

- An authenticated oracle with 30-second and 300-second TWAP references.
- A proprietary keeper for position protection and liquidation.
- An event-driven market indexer with native OHLCV generation.
- A wallet-first execution gateway for transaction preparation, simulation and reconciliation.
- An on-chain settlement protocol built with Rust and Anchor.
- An Adaptive Risk Engine that evaluates market conditions, exposure and funded capacity.

Our current Hybrid Liquidity Engine combines shared native SOL backing, isolated margin and funded position reserves. Its next evolution expands this architecture through four complementary layers: Internal Netting, Master Pool, External Counterparties and Spot Liquidity Router.

By integrating existing on-chain liquidity through future authorized execution and hedging, Dardo aims to reduce the need for isolated, market-by-market liquidity bootstrapping and enable increasingly capital-efficient perpetual markets across Solana.

Our public Alpha delivers a functional trading and liquidity provision experience using virtual SOL. Separately, our private Devnet pilot successfully finalized long and short trading lifecycles at 100× leverage.

As of December 8, 2026, our bounded Devnet reconciliation verified at least 6,484 successful finalized transactions, including 6,470 oracle publications, four trading transactions and ten protocol operations. Our final Alpha release passed all 49 functional and browser acceptance tests.

Dardo is continuously strengthening its infrastructure, expanding market coverage and advancing liquidity integrations toward a progressive Mainnet release.

Our vision extends beyond the trading terminal: to build capital-efficient perpetuals infrastructure for Solana's emerging assets.

**Dardo — Built on Solana. Building toward Mainnet.**

## Problem statement
Emerging Solana assets can attract active spot liquidity yet lack suitable perpetual markets. Reliable price feeds, risk-qualified execution and dedicated liquidity make launching each new market costly and fragmented.

## Solution statement
Dardo combines a wallet-first trading experience with shared native SOL backing, isolated margin, funded reserves and adaptive market admission. Its own oracle, indexer, gateway, keeper and on-chain settlement logic coordinate risk-qualified perpetual trading. The Mainnet roadmap adds explicit netting, collateralized counterparties and spot hedging.

## Innovation statement
Dardo treats liquidity as an orchestration problem rather than requiring independent capital pools for every asset. Shared funded backing is implemented today; explicit collateralized pair code exists separately. Broader netting, external counterparties and authorized spot routing are in active development, not deployed Mainnet capabilities. External spot reserves are not Dardo collateral.

## Technical description
The authenticated oracle verifies eligible source identity and publishes ordered observations with 30s/300s TWAP references; program and risk controls evaluate freshness, divergence, depth, volatility and funded capacity. The native indexer separately processes compatible swaps and reconciles amounts to produce OHLCV. The execution gateway prepares and simulates exact wallet-signed instructions and reconciles outcomes. The keeper checks eligible protection/liquidation actions. Rust/Anchor enforces native SOL custody, isolated margin, reserves, fees and atomic settlement. Helius provides infrastructure access to Solana; Dardo develops the protocol-specific logic.

## Solana ecosystem contribution
Dardo targets the long tail of Solana-native assets with native SOL custody, wallet signing, on-chain settlement and native swap receipt processing. Future authorized spot execution through PumpSwap and Raydium and subsequent wallet/terminal/API integrations aim to increase ecosystem composability.

## Current development status
Public Alpha R32 is deployed and founder-validated; virtual SOL, synthetic chart history and reference market data. Separate private Devnet pilot finalized four transactions across 100× long and short lifecycles. 45 functional plus four browser acceptance tests passed; 93 historical Beta offline checks remain separate. No Mainnet execution or independent audit claimed.

## Mainnet roadmap
0. Protocol foundation: public Alpha, Devnet pilot, native infrastructure and evidence.
1. Protocol hardening: security and economic review, adversarial testing, solvency, oracle/keeper reliability, indexing coverage and observability.
2. Capital-efficient Mainnet markets: progressive admission, committed LP capital, risk-adjusted limits and reserves.
3. External liquidity integration: collateralized counterparties, funding, authorized spot routing, slippage/cost-aware hedging and rebalance.
4. Universal perpetual markets: automated eligibility, wider coverage and APIs/SDKs for wallets, terminals and apps.
No fixed dates or unqualified guarantees.

## Business model
Potential trading and execution fees and B2B infrastructure/API/SDK services; future liquidity, financing or hedging services only where economically viable. Net revenue must account for LP incentives, external fees, financing, hedging and operations; funding transfers are not automatically revenue. No revenue, user count or TVL claimed.

## Technical evidence
Bounded owner RPC reconciliation 2026-12-08T08:23:25.350Z, cutoff slot 530761201: 6,484 unique successful finalized transactions (6,470 oracle, 4 trading, 10 protocol; no keeper-signed settlement identified). All five historical seeds recovered, 6,500 RPC read budget reached; minimum, not complete history or commercial traction. Full report offline consistency verified, separate from browser bundle. See docs/DARDO_R28_TECHNICAL_EVIDENCE.md. Public Alpha 49/49 tests passed; historical Beta 93 offline checks separate. No fresh RPC reads.

## Technology and attribution
Rust, Anchor, Solana CLI/Agave, LiteSVM, Helius RPC/WebSocket, Next.js, React, TypeScript, Lightweight Charts, SQLite, GitHub/Codespaces, Vercel, Supabase, Playwright. Phantom/Solflare for wallet tests; PumpSwap and supported Raydium pools as data/decoder targets. GeckoTerminal and DEX Screener are public Alpha reference data providers, not execution oracles. Existing open-source dependencies retain their licenses. Dardo-specific hackathon work includes the protocol logic, infrastructure and product experience; no endorsement or independent audit claimed.

## Links and submission
Live demo: https://dardo-alpha.vercel.app/
Devnet program: https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet
Portal: https://hackathons.solana.com/hackathons/perps-and-prediction-markets/submit
Public rules checked 8 Dec: Main Track, registration, one submission per team, at least one GitHub/demo/video link, edits until 16:00 ET / 15:00 Mexico center, disclose reused OSS. Authenticated field names/lengths unknown. Founder sign-in and provisional submission first; technical film then brand film, separate production workspace and founder-approved creative direction. No public operational repo or fabricated video links. Do not publish secrets.
