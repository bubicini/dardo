# Dardo Beta — first owner-reported Devnet lifecycle

Checkpoint: `9a0f4080bb720226a64148c0e0f52dad434d80dc` (December 6, 2026). Network: Solana Devnet, test SOL only. Market CLAUDIA/SOL, margin 0.05 SOL, leverage 100x, notional 5 SOL. Owner supplied two browser screenshots showing the position during open confirmation (OI 5 SOL) and after close submission (OI 0, no open positions), and reports both trades confirmed.

- Opening: https://explorer.solana.com/tx/5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa?cluster=devnet
- Closing: https://explorer.solana.com/tx/4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs?cluster=devnet

External Explorer detail could not be retrieved by assistant; screenshots show confirmation in progress, not finalized receipt status. Acceptance requires matching both finalized successful receipts and stopped-runtime flatness / no unresolved journal rows. Do not infer realized PnL from wallet balance screenshots. Alpha is simulation-only; this evidence is separate and scoped to private Beta. No assertion of persistent uptime, unrestricted markets, or Mainnet execution. The pilot uses cached auxiliary chart/catalog data, separately from authenticated execution prices.

## Stopped-runtime reconciliation (owner-supplied terminal log)

Both submissions returned HTTP 200, with subsequent receipt reads. Runtime reached readiness at elapsed 319 s, remained Active in all 51 recorded assessments through elapsed 582 s, maximum sample gap 7 s, last rolling span 353 s. Stopped checks at slots 530261995–530261996 show all three markets flat, shared capital 51.002956689 SOL, owner attempts 2 (90,000 lamports recorded), keeper attempts 0, zero unresolved rows. This supports operational acceptance of the single cycle. The old `RENEWAL_RECEIPTS` counters describe only pending rows, not historical successful receipts; exact signatures and finalized success must still be independently re-read. No exact realized PnL claimed. No additional trade or keeper liquidation claimed.
