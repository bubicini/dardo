# Gate 4C — confirmed Devnet smoke, 2026-12-03

## Accepted baseline
Owner Codespaces executed review/gate4c-sbpfv3 at 54fa640. pnpm test:live: 34/34 pass, zero skipped. Prior full pnpm verify CI run 47041926342 passed at a394c31 before subsequent narrowly scoped operational fixes; full final consolidated-tree CI is still required. This checkpoint records the owner's verified terminal receipts; the supervisor did not independently query the transactions.

- Program: GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM.
- SBPFv3 ELF 640832 bytes, SHA256 d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9; IDL SHA256 7531598cd62ac7751349044762b3661103d73affce2bcc14a5b5b405afc6a34a.
- Deployment slot 528928112; signature 2ovpVkiFPJmw81uCGLPm4NisnwM4NyzsEUfSJiWaYnThYjSJs5op6fdn8grQygXG852s9v2wr8b59cBg6BTHos81.
- Market TROLL/SOL 6tHufjgeaZdhTvDqSv1aMGBEVz69isf1aEavZqfY8WgB; canonical pool 4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama.
- Discovery depth 62183691715 lamports at Mainnet slot 476877968. Relay sequences 135–192: 58 confirmed publications, authentic source timestamps 1796280936–1796281256, 320 seconds continuous after restart, gaps 5–10s. Four transient RPC/runtime degradations without a gap reset. Bounded clock-wait fix validated in live operation.
- Activate slot 528942256: 4MQhkYfyTegyoNcGshEAneKEY35QguMzFi7QVNgUpWPk5k6zDaQ7U7EYi6YoxTy1GfvA1HPhGvwonEbdTtm5atdA.
- Open LONG 5x slot 528942262: 5g1dd1LJQN93HmBkd9iGjKphYPhZZVdg3LpgeoicZh1eXGhwKgHLNmxUQvyBHAroFUPeHc3XEm74W8JmuTs6b3e2.
- Close slot 528942268: 45W6r7PeN3tHuKjrGL6fhhCYiHotrULH1az3E55X3PFk89K72bR45SytTkGpe1JFQAbGDoBdQBTLdrgskkM1mQUF; margin 1000000 lamports, nominal 5000000, open fee 3000, payout 997000, net trading delta -6000 lamports before network fees.
- Withdraw margin slot 528942276: 2MVAecfS9Yj84uQYzM3t8ToUZj3BnCdSgnEBgksFayDF676RzsUHCpkxvevwavijxyDQci7ZFsJEhxuugHCG326h.
- Withdraw LP and smoke confirmed slot 528942283: 4xmwyD42F8MU9GN2UCpqyDEjF7bbcCEFTRLKV5g6GzsLgZSytkpkv5VceMs18p1axkQBdc64v3umhRLguHsSN7cj.
- Smoke verified opening reserve/margin deltas, close payout and settlement receipt, and final free/locked/reserved balances zero; demo LP shares withdrawn. No independently verified current balance or ongoing service availability. Smoke's relay stops when finished, so market will become stale until restarted. Permissionless keeper settlement and high leverage are not demonstrated by this voluntary close.

## Next work
Gate 4C deployment and smoke PASS. Consolidation to main pending: branches diverged, preserve both documentation histories, all reviewed code and tested candidate hashes. Run full CI on consolidated candidate once, review result, then merge via PR; no new deployment. Do not repeat smoke just to record it. Separate Gate 4D branch from consolidated baseline. Read docs/R07_AND_HIGH_LEVERAGE.md; initial focused read-only feasibility/quantitative risk analysis, not an upgrade or cap removal. 25/50/100 tiers need genuine independently verified eligibility, aggregate manipulation-cost analysis, and reviewed migration/recovery. R07 remains frozen. Last quota reported 3% five-hour /63% weekly; stale, owner must provide updated readings before new Codex task. No additional owner terminal commands at this point.
