# Invariant verification

| ID | Invariant | Evidence or gate |
|---|---|---|
| INV-001 | Conservation and physical coverage | Python randomized ledger and Rust pure quote conservation. Physical balances Gate 2. |
| INV-002 | Exact reserves and solvency | Rust reserve-release property and projected tier boundaries. Atomic reservation Gate 2. |
| INV-003 | Bounded PnL and fees | Rust, Python and TypeScript settlement vectors for both sides. |
| INV-004 | Rollback on rejection | Gate 0 probe preserves account data on wrong authority. Financial rollback Gate 2. |
| INV-005 | Flat-state LP share fairness | Rust share vectors and Python LP baseline. Donations and physical redemption Gate 2. |
| INV-006 | One-shot settlement and identity | Persistent nonce and retry tests Gate 2. |
| INV-007 | Market isolation | Cross-market rejection Gate 2. |
| INV-008 | Account authorization | The local validator verifies the upgrade authority on config initialization. Gate 0 probe checks its authority. Custody, oracle and session roles remain in Gates 2–3. |
| INV-009 | Session scope and limits | Gate 3. |
| INV-010 | Oracle freshness, order and coverage | Rust TWAP vectors cover window and gaps. Authenticated update Gate 3. |
| INV-011 | Risk tier monotonicity and projected caps | Rust exact tier boundary, stale health and skew tests. Authenticated integration Gate 3. |
| INV-012 | Halt, recovery, withdrawal | Gate 3. |
| INV-013 | Signed quote bounds | Gate 2. |
| INV-014 | Fixed-point parity and overflow | Settlement vectors Rust/Python/TS, Rust mul-div edges. |
| INV-015 | Compute and space limits | Measure with full oracle history and populated state in Gate 3. |
| INV-016 | Credential and cluster guard | Ignored secrets and read-only Devnet genesis probe. Bundle and deployment guards Gates 4–6. |

Run `pnpm test:math` for the pure suite. Its decimal-string corpus lives in
`tests/fixtures/golden_vectors.json`. Run `pnpm verify` for the separate SBF
probe and browser smoke too.
