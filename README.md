# Dardo Protocol

**Trade the wildest markets on Solana.**

Up to 100× leverage, subject to market eligibility and funded risk limits.

[Explore the public Alpha](https://dardo-alpha.vercel.app/) · [Verified Devnet program](https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet)

## Spot liquidity exists. Perps should too.

Dardo is building capital-efficient perpetuals infrastructure for Solana's emerging assets. We combine a wallet-first trading experience with our own authenticated oracle, native market indexer, execution gateway, protection and liquidation keeper, adaptive risk engine and on-chain settlement protocol.

The current Hybrid Liquidity Engine combines shared native SOL backing, isolated margin and funded payout reserves. Its evolution aims to expand capital efficiency through explicit exposure netting, collateralized external counterparties and authorized spot hedging. Existing spot reserves do not belong to Dardo and are not automatically available as collateral.

## Evaluate the product

The [public Alpha](https://dardo-alpha.vercel.app/) uses virtual SOL, synthetic chart history and reference market data. It is distinct from our private Devnet pilot, which finalized long and short opening and closing lifecycles at 100× leverage. No Mainnet execution or independent external security audit is claimed.

The accepted R32 source is pinned at [`af8544f`](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64). All source links below refer to that exact snapshot.

| Component | Source |
|---|---|
| On-chain protocol, custody, risk and settlement | [Rust / Anchor](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/programs/adaptive-perps) |
| SDK and IDL | [packages](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/packages) |
| Oracle, keeper, risk and execution | [services/hybrid](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/services/hybrid) |
| Market discovery, receipt processing and OHLCV | [services/market-data](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/services/market-data) |
| Trading terminal and Alpha | [apps/web](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/apps/web) |
| Test suite and reference math | [tests](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/tests) / [reference](https://github.com/bubicini/dardo/tree/af8544fc7055864ce45130666775dd5828129c64/reference) |

## Technical evidence

The bounded owner RPC reconciliation at 2026-12-08 08:23 UTC (cutoff slot 530761201) identified at least **6,484 unique successful finalized Devnet transactions**: 6,470 oracle publications, four trading transactions and ten protocol operations. This is a minimum within the available coverage, not trading volume, user traction or a complete history. The full report was checked offline for consistency. Four trading receipts:

- [100× long open](https://explorer.solana.com/tx/5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa?cluster=devnet)
- [100× long close](https://explorer.solana.com/tx/4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs?cluster=devnet)
- [100× short open](https://explorer.solana.com/tx/5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE?cluster=devnet)
- [100× short close](https://explorer.solana.com/tx/njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE?cluster=devnet)

R32 acceptance: 45 functional tests, four browser tests, TypeScript and production build passed. See [evidence methodology](docs/DARDO_R28_TECHNICAL_EVIDENCE.md) and [evidence manifest](apps/web/app/r07/alpha/devnet-evidence.json).

## Reproduce the Alpha

Use a clean Linux checkout, Node 22–24, pnpm 10.33.0 and supported Chromium. Do not configure live signers or production credentials for this review.

```sh
git checkout --detach af8544fc7055864ce45130666775dd5828129c64
corepack pnpm install --frozen-lockfile
corepack pnpm exec playwright install chromium --only-shell
bash scripts/product-story-offline.sh alpha
```

See [toolchain setup](docs/TOOLCHAIN.md) for dependencies and full local protocol tests.

## Architecture and roadmap

- [Technical architecture](docs/DARDO_R28_TECHNICAL_ARCHITECTURE.md)
- [Risk model and invariants](docs/INVARIANTS.md)
- [Mainnet roadmap](docs/DARDO_R28_MAINNET_ROADMAP.md)

Mainnet rollout is contingent on security and economic review, funded liquidity, operational resilience and market eligibility.

## Attribution and rights

Dardo-specific code is made available for inspection. No general open-source license is granted for Dardo's own code at this time. All rights reserved, subject to applicable law, GitHub's Terms of Service and existing third-party license obligations.

Rust, Anchor, Solana SDKs/Agave, Helius RPC/WebSocket, Next.js, React, TypeScript, Lightweight Charts, SQLite, Supabase, Vercel, LiteSVM and Playwright are external tools and dependencies. GeckoTerminal and DEX Screener supply public Alpha reference data. Phantom and Solflare were used for wallet testing. Third-party code and assets remain subject to their respective licenses and rights; see [existing notices](docs/licenses). Third-party token and wallet names and marks identify their respective products and assets; no ownership or endorsement is claimed. This notice does not override third-party rights.

**Dardo — Built on Solana. Building toward Mainnet.**
