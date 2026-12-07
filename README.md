# Dardo — Trade the long tail.

Solana-native perpetuals for graduated memecoins, designed around a wallet-first terminal, authenticated price observations and funded risk limits.

**[Explore the public Alpha](https://dardo-alpha.vercel.app)** · No wallet or real funds required. It is a browser simulation, not a live exchange.

## What works today

| Track | Evidence | Boundary |
|---|---|---|
| Public Alpha | R07 terminal with simulated long/short and position lifecycle | Virtual SOL only; optional public reference market data |
| Private Devnet Beta | Owner-reconciled 100x CLAUDIA/SOL long and short cycles, 0.05 test SOL margin and 5 SOL notional each, four finalized successful transactions | Single demonstrated market; bounded pilot, private owner and manual closes |
| Optimized Beta source | 91 technical tests, two Chromium viewport tests, typecheck and production build accepted | Offline synthetic browser data, not a new deployment or live trading test |

## Architecture

- Rust/Anchor program: native SOL accounting, risk admission, funded reserves and settlement.
- TypeScript SDK and R07 terminal: wallet-first reviewed transaction, local wallet signing and reconciled receipt.
- Authenticated price publisher: verified source observations, ordered updates, 30/300-second TWAP and freshness checks.
- Keeper: protective settlement candidate verification, simulation, durable journal and receipt reconciliation.
- Native receipt indexer: decoded and verified blockchain events, SQLite, resumable cursors and OHLCV snapshots; historical coverage is partial. Display data does not authorize execution.

Helius provides RPC access. Solflare was used for the demonstrated private Devnet cycles. The Alpha's optional reference-market provider is not a dependency of Beta's native chart or execution price.

## Verify the evidence

- [Devnet pilot and four finalized receipt links](docs/BETA_DEVNET_EVIDENCE.md)
- [Accepted optimized Beta checkpoint and scope](docs/BETA_OPTIMIZATION_PLAN.md)
- [Demo and reproducibility runbook](docs/HACKATHON_DEMO_RUNBOOK.md)
- [Submission working draft](docs/HACKATHON_SUBMISSION.md)

Exact source checkpoints: public Alpha `2115df3fb12ad5702b99bb4dfc3b17c5eb34fb1d`; optimized Beta offline acceptance `90404013f56cf1fe2edea7fb9df1c25fd4fc54c2`. This branch contains the Beta candidate and delivery documentation; it is not the public Alpha deployment branch.

With authorized repository access, use a clean isolated checkout of the exact Beta checkpoint, Node 22–24, pinned pnpm 10.33.0, installed dependencies and Chromium. No private dotenv files or credentials.

```bash
bash scripts/beta-p0e-offline.sh
```

Expected: `DARDO_P0E_OFFLINE_PASS`, 35 focused + 56 regression + 2 browser tests. Browser requests use synthetic fixtures; no actual wallet or trade. The runner does not install dependencies or activate private workers.

## Earlier local program verification

The original V2 vertical uses isolated native SOL vaults, LP shares and reserved maximum position profits. The local trading vertical was verified on LiteSVM and Agave with authenticated deterministic fixture prices. The historical full local test command is `pnpm verify`; fixture artifacts are built separately with `pnpm build:fixture`. Start with [toolchain setup](docs/TOOLCHAIN.md) and consult [historical development status](STATUS.md). Those earlier gate records do not by themselves certify the current V4 release.

## Safety and release status

Experimental protocol; not audited for Mainnet. No public real-money trading, guaranteed 100x availability, full historical coverage or unlimited payouts claimed. Independent worker lifecycle, live V4 keeper settlement, economic stress calibration, network-scale performance and public admission remain work in progress. Do not publish or activate the private owner runtime, use real funds, or run governance/deployment scripts merely to reproduce the demo.
