# Dardo — Trade the wildest markets on Solana.

**Up to 100×. Adaptive risk. Hybrid liquidity. Both directions.**

Dardo is a perpetuals protocol for Solana's emerging assets. Alpha is a browser-based interactive experience using virtual SOL and synthetic prices. Private Devnet validated 100× long/short lifecycles, with a separate compiled-program and offline test record. No Mainnet execution, live user/volume figures, or external audit is claimed.

**Spot liquidity exists. Perps should too.** The current V4 foundation implements shared SOL backing, isolated position margin, funded payout reservations, market and aggregate risk limits, and authenticated execution. Dardo's own authenticated oracle (30s/300s TWAP), native receipt-to-OHLCV indexer, execution gateway, keeper, and Solana program address long-tail data and execution constraints. The roadmap expands explicit netting orchestration, collateralized external counterparties and future authorized spot execution/hedging; spot pools' reserves are not Dardo capital.

## Submission materials
- [R28 strategy and submission copy](docs/DARDO_R28_FINAL_ALPHA_SUBMISSION_STRATEGY.md)
- [Technical architecture](docs/DARDO_R28_TECHNICAL_ARCHITECTURE.md)
- [Roadmap and business model](docs/DARDO_R28_MAINNET_ROADMAP.md)
- [Evidence methodology](docs/DARDO_R28_TECHNICAL_EVIDENCE.md) / [evidence manifest](apps/web/app/r07/alpha/devnet-evidence.json)
- [Editable pitch and video scripts](docs/DARDO_R28_PITCH_AND_VIDEO.md)
- [Change and acceptance record](docs/DARDO_R28_CHANGELOG.md)

## Development
Node 22, pnpm 10.33.0. See [toolchain setup](docs/TOOLCHAIN.md). Existing repository setup and approved dependencies are required. On a clean checkout with dependencies installed, run `bash scripts/product-story-offline.sh alpha` for focused tests, TypeScript, production build and desktop/mobile browser smoke. Full protocol verification: `pnpm verify` (requires pinned Rust/Anchor/Solana tools, fixture build and validator). See [STATUS.md](STATUS.md) and [invariants](docs/INVARIANTS.md) for executed versus pending checks. Do not interpret browser simulations or local validator results as Devnet transactions.

## External tools and attribution
Rust, Anchor, Solana CLI/Agave, LiteSVM, Helius RPC/WebSocket, Next.js, React, TypeScript, Lightweight Charts, SQLite, GitHub/Codespaces, Vercel, Supabase and Playwright; Phantom and Solflare for wallet tests. PumpSwap and supported Raydium pools are data sources/decoder targets; future execution integration is not deployed. GeckoTerminal and DEX Screener supply Alpha reference market data, not authenticated execution prices. Existing open-source tools, SDKs and components retain their respective licenses. Review pinned dependencies, source notices and third-party assets before external publication; this does not assert an independent license audit. No endorsement implied.

## Devnet evidence snapshot — December 8, 2026
At least **6,484 successful finalized Devnet transactions** verified by the bounded owner RPC reconciliation at 08:23 UTC (slot 530761201): 6,470 oracle publications, 4 trading, 10 protocol operations. All five historical seed receipts recovered. History scan reached its read limit, so this is a minimum, not a total or user-activity metric. See [scope and methodology](docs/DARDO_R28_TECHNICAL_EVIDENCE.md).
