# Dardo Beta — reconciled 100x Devnet pilot

Checkpoint: `9a0f4080bb720226a64148c0e0f52dad434d80dc` (December 6, 2026). Network: Solana Devnet, test SOL only. Market CLAUDIA/SOL, margin 0.05 SOL, leverage 100x, notional 5 SOL. Owner supplied two browser screenshots showing the position during open confirmation (OI 5 SOL) and after close submission (OI 0, no open positions), and reports both trades confirmed.

- Opening: https://explorer.solana.com/tx/5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa?cluster=devnet
- Closing: https://explorer.solana.com/tx/4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs?cluster=devnet

External Explorer detail could not be retrieved by assistant; screenshots show confirmation in progress, not finalized receipt status. The final reconciliation below now matches both finalized successful receipts and stopped-runtime flatness / no unresolved journal rows. Do not infer realized PnL from wallet balance screenshots. Alpha is simulation-only; this evidence is separate and scoped to private Beta. No assertion of persistent uptime, unrestricted markets, or Mainnet execution. The pilot uses cached auxiliary chart/catalog data, separately from authenticated execution prices.

## Stopped-runtime reconciliation (owner-supplied terminal log)

Both submissions returned HTTP 200, with subsequent receipt reads. Runtime reached readiness at elapsed 319 s, remained Active in all 51 recorded assessments through elapsed 582 s, maximum sample gap 7 s, last rolling span 353 s. Stopped checks at slots 530261995–530261996 show all three markets flat, shared capital 51.002956689 SOL, owner attempts 2 (90,000 lamports recorded), keeper attempts 0, zero unresolved rows. This supports operational acceptance of the single cycle. The old `RENEWAL_RECEIPTS` counters describe only pending rows, not historical successful receipts; the later historical reconciliation below re-read all four exact signatures and returned FINALIZED_OK. No exact realized PnL claimed. No additional trade or keeper liquidation claimed.

## Second owner-reported Devnet lifecycle — SHORT 100x

December 6, 2026; runtime revision requested `a373536c83cbd7bc0570ff5d4d2ea32590e1e0c9`. Owner reports finalized opening and manual close of CLAUDIA SHORT 100x, 0.05 test SOL margin, 5 SOL notional. Screenshot shows Active, OI 5 SOL, SHORT position and opening confirmation in progress.

- SHORT receipt (later slot): https://explorer.solana.com/tx/njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE?cluster=devnet
- SHORT receipt (earlier slot): https://explorer.solana.com/tx/5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE?cluster=devnet

Both finalized receipts and the stopped-flat state are now confirmed by the final reconciliation below; instruction labels need direct decoding. No claim of additional market eligibility or keeper-triggered settlement.

## Architecture correction

The temporary GeckoTerminal reference chart added in a373536 was not approved as a Beta dependency. Restore the native chart and own receipt indexer; do not enable auxiliary upstream RPC traffic during the scoped trading pilot. Sparse cached history remains an explicit limitation. Alpha is unchanged. A separate ingestion/backfill and resource scheduling plan requires owner approval before changing architecture or enabling new external services.

## Final reconciliation — four historical receipts

Owner-provided stopped-runtime check on revision a373536 re-read all four listed signatures against finalized status: 5Wsr…ykWa slot 530261008, 4tLd…kJs slot 530261098, 5YzM…gcPE slot 530268301, njNX…HYBE slot 530268525, all FINALIZED_OK with recorded fee reservations 45000 lamports each. The two SHORT signatures were originally labeled in reverse chronological order; do not assign instruction type without decoding the actual transactions. All three markets flat at slots 530269144–147, shared capital 51005898968 lamports, no locked/reserved/OI/orders/positions/pairs, unresolved rows 0, owner attempts 4, keeper attempts 0. In the supplied segment: 64 oracle assessments (58 submitted, 5 cadence, 1 blocked), 38 Active / 23 Warmup / 3 Reduce only, max gap 8s, final rolling span 355s. 100x readiness fluctuated with risk and transient RPC constraints; not sustained universal availability. User reports Codespace stopped. The native indexer remains separate from execution. No new chain writes or independent keeper settlement claimed.

## Native index maintenance

Revision 1124590 adds an explicit stopped-runtime native refresh mode using the existing sourceEngine, reviewed program pins, SQLite and shared Helius governor. It reads only the three manifest markets, one head page and, if caught up, one historical page each. Historical pages stay within the reviewed program revision; gaps remain marked partial, and cursor/event/audit writes are transactional. No external OHLCV provider, no oracle or owner signer, no execution permission. Maximum 300 admitted requests, low priority, 8/s shared admission ceiling, 120s admission window (in-flight work can finish later). Existing market-data service remains cache-only during the private trading lease. This is a bounded maintenance step, not a complete multi-market ingestion service or proof of full historical coverage.
