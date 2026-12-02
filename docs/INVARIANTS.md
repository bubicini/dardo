# Invariant verification

| ID | Invariant | Evidence or gate |
|---|---|---|
| INV-001 | Conservation and physical coverage | LiteSVM and Agave reconcile actual vault lamports against LP capital, margin, fees and keeper payout. Rent and protocol-external network fees are separate. |
| INV-002 | Exact reserves and solvency | On-chain reservations track two opposing positions independently. The projected risk check rejects an opening that exceeds available capacity. |
| INV-003 | Bounded PnL and fees | Rust, Python and TypeScript settlement vectors for both sides. |
| INV-004 | Rollback on rejection | A withdrawal failing after a successful open instruction rolls back the entire transaction in LiteSVM. Failed price, signer and limit checks preserve accounts. |
| INV-005 | Flat-state LP share fairness | Rust share rounding vectors. Both SBF suites reject LP changes with open exposure and redeem accounted capital while preserving donations and rent. |
| INV-006 | One-shot settlement and identity | Closing removes the position PDA. Both SBF suites reject repeat settlement and nonce reuse. The user-margin nonce persists after withdrawal. |
| INV-007 | Market isolation | Both runtimes reject a substituted market vault or feed. The second market accounts stay unchanged across all tested flows. |
| INV-008 | Account authorization | Agave verifies upgrade-authority configuration. The SBF suites verify admin-only custody setup, price publisher and trader-only voluntary close. Session roles follow in Gate 3. |
| INV-009 | Session scope and limits | Gate 3. |
| INV-010 | Oracle freshness, order and coverage | Rust duration-weighted TWAP vectors. SBF rejects wrong publisher, invalid price and non-incrementing sequence. LiteSVM also rejects an expired mark. Live oracle and breaker follow in Gate 3. |
| INV-011 | Risk tier monotonicity and projected caps | Rust exact tier boundary, stale health and skew tests. Authenticated integration Gate 3. |
| INV-012 | Halt, recovery, withdrawal | Gate 3. |
| INV-013 | Signed quote bounds | The SBF suites exercise opening fee and directional price limits, sequence, expiry and voluntary minimum payout. |
| INV-014 | Fixed-point parity and overflow | Settlement vectors Rust/Python/TS, Rust mul-div edges. |
| INV-015 | Compute and space limits | Gate 2 account allocations have size tests. Full oracle-history compute limits remain in Gate 3. |
| INV-016 | Credential and cluster guard | Ignored secrets and read-only Devnet genesis probe. Bundle and deployment guards Gates 4–6. |

Run `pnpm test:math` for the pure suite. Its decimal-string corpus lives in
`tests/fixtures/golden_vectors.json`. Run `pnpm verify` for both SBF builds, LiteSVM, Agave with the confirmed-balance UI, and Playwright.
