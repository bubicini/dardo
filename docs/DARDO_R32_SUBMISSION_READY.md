# Dardo R32 — submission-ready copy
Owner public acceptance: 2026-12-08, release af8544fc7055864ce45130666775dd5828129c64. Main Track; no pm-AMM bounty. Public demo https://dardo-alpha.vercel.app/. Keep operational repository private. No submission performed; authenticated form requires founder sign-in.

## Project name
Dardo

## One-liner
Perpetuals for emerging assets on Solana.

## Project description (English)
Spot liquidity exists. Perps should too.

Dardo is a native Solana perpetuals protocol designed to unlock long and short exposure to emerging assets. New tokens can attract active spot markets, yet launching sustainable perpetual markets requires reliable prices, executable liquidity, funded risk capacity and settlement infrastructure.

We built Dardo from the protocol up: an authenticated oracle with 30-second and 300-second TWAP references, a native swap indexer with OHLCV generation, an execution gateway, a keeper, an Adaptive Risk Engine and a Rust/Anchor on-chain settlement program. The current Hybrid Liquidity Engine uses shared native SOL backing, isolated margin and funded position reserves to support risk-qualified exposure of up to 100×. Our wallet-first execution flow eliminates a separate margin-deposit step in the private Devnet pilot.

Our public Alpha lets anyone explore markets, open and manage simulated long and short positions, and interact with the Pool using virtual SOL and synthetic chart history. Separately, our private Devnet pilot finalized both long and short open-and-close lifecycles at 100×. A bounded reconciliation verified at least 6,484 successful finalized Devnet transactions as of December 8, 2026 at 08:23 UTC: 6,470 oracle publications, four trading transactions and ten protocol operations. These are development transactions, not user traction. Alpha R32 passed 45 functional and four browser tests.

We are actively developing the next evolution of our Hybrid Liquidity Engine: explicit netting orchestration, shared capital, collateralized external counterparties and authorized spot routing for future hedging and execution. The goal is to make perpetual market creation more capital-efficient by connecting Solana's existing liquidity rather than requiring every market to bootstrap an independent pool. External spot reserves are not Dardo collateral; these integrations are roadmap features, not live Mainnet execution.

Dardo is built for Solana's emerging markets, with a progressive Mainnet release subject to operational, capital and security readiness.

## Technology and attribution
Dardo-specific development presented was built during the hackathon window. Rust, Anchor, Solana CLI/Agave, LiteSVM, Helius RPC/WebSocket, Next.js, React, TypeScript, Lightweight Charts, SQLite, GitHub/Codespaces, Vercel, Supabase, Playwright. Phantom/Solflare for wallet tests; PumpSwap and supported Raydium pools as data/decoder targets. GeckoTerminal and DEX Screener are public Alpha reference data providers, not execution oracles. Open-source dependencies retain their licenses. No endorsement or independent audit claimed.

## Links and evidence
Live demo: https://dardo-alpha.vercel.app/
Devnet program: https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet
Four pilot receipt links in public How it works and the frozen devnet-evidence.json manifest. Historical Beta offline 93 checks separate from Alpha 49 and Devnet transactions. No fresh RPC reads. Video links to be added after recording/upload. Do not claim public repository access, live user counts, trading volume, keeper-signed liquidation on Devnet, or Mainnet execution.
