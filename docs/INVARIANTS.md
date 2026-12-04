# Invariant verification

| ID | Invariant | Evidence or gate |
|---|---|---|
| INV-001 | Conservation and physical coverage | Both local runtimes reconcile vault lamports with the LP, margin and fee ledgers and keeper reward. Delegated trades also account for rent and separate transaction fees. |
| INV-002 | Exact reserves and solvency | Gate 2 opposing reservations and capacity rejection remain green. The default SBF applies authenticated depth to projected exposure before opening. |
| INV-003 | Bounded PnL and fees | Rust, Python and TypeScript settlement vectors for both sides. |
| INV-004 | Rollback on rejection | LiteSVM checks rollback after opening followed by a rejected withdrawal. Both runtimes check unchanged session and funds after insufficient margin following session consumption and after a rejected payout limit. |
| INV-005 | Flat-state LP share fairness | Rust share rounding vectors. Both SBF suites reject LP changes with open exposure and redeem accounted capital while preserving donations and rent. |
| INV-006 | One-shot settlement and identity | Closing removes the position PDA. Both SBF suites reject repeat settlement and nonce reuse. The user-margin nonce persists after withdrawal. |
| INV-007 | Market isolation | Vault, feed and delegated session substitution fail on both runtimes. Existing second-market custody isolation remains covered. |
| INV-008 | Account authorization | Agave verifies upgrade-authority setup, separate source registration signatures and the registered publisher. Delegation checks actor while owner-only withdrawal rejects the session signer. |
| INV-009 | Session scope and limits | The shared SBF tests cover A→revoke→B→A, old generation and authorization replay, expiry, independent fee and rent payers, scope, notional/leverage, order count and cumulative spend. |
| INV-010 | Oracle freshness, order and coverage | LiteSVM verifies exact unequal-duration TWAP, source mismatch, stale and future time, repeated sequence and source slot, and coverage reset. Agave verifies the PumpSwap wire snapshot through authenticated relay publication and rejects activation during WARMUP. |
| INV-011 | Risk tier monotonicity and projected caps | Rust tests each exact tier boundary and directional exposure. Default SBF verifies authenticated 50 SOL depth at 10x, refusal one lamport below it and refusal of 11x. |
| INV-012 | Halt, recovery, withdrawal | LiteSVM observes WARMUP, ACTIVE, REDUCE_ONLY, severe HALTED, stale time and recovery after three coherent updates. It checks close in REDUCE_ONLY, close/settle refusal in HALTED and free-margin withdrawal. |
| INV-013 | Signed quote bounds | Opening and closing accept only a nondecreasing oracle sequence up to three updates ahead of the signed quote, within its signed deadline. The signed fee maximum, directional entry limit and payout minimum still apply. Delegated transactions bind a generation independent of position nonce. |
| INV-014 | Fixed-point parity and overflow | Settlement vectors Rust/Python/TS, Rust mul-div edges. |
| INV-015 | Compute and space limits | Rust layout checks assert the 2,256 B feed, 147 B source and 132 B session. LiteSVM reports per-instruction peaks with a full oracle ring. |
| INV-016 | Credential and cluster guard | Tests run against LiteSVM and loopback Agave. The local revoke control checks the owner wallet. Fixture initialization fails in the default SBF. Gate 4B tests reject Mainnet and wrong-genesis writes. Gate 4C unit tests reject a fixture binary, mismatched upgrade authority and partial loader state. Operational custody is reported by the owner. Authenticated Gate 4C preflight remains pending. |

Run `pnpm test:math` for the pure suite. Its decimal-string corpus lives in
`tests/fixtures/golden_vectors.json`. Run `pnpm verify` for both SBF builds, LiteSVM, Agave with the confirmed-balance UI, and Playwright.

Gate 5B adds browser evidence for INV-001, INV-002, INV-005, INV-008, INV-009, INV-010, INV-011, INV-013 and INV-016. The tests check physical vault balances and reservations after signed trades, locked LP shares, owner-signed revocation, source-sequence changes during consent, Devnet genesis, wallet rejection and confirmed-state reconciliation. [Gate 5B checkpoint](checkpoints/gate-5b.md).

Gate 5D-A adds private-gateway evidence for INV-006, INV-013 and INV-016.
`pnpm test:terminal-rpc` covers signature and Dardo packet scoping,
duplicate submission, confirmed context floors, fixed cluster and bounded
read retries. The terminal browser fixtures exercise the gateway with both
wallets and signed packets. [Gate 5D-A checkpoint](checkpoints/gate-5d-a.md)
