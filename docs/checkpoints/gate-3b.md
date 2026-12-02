# Gate 3B — Dardo local verification

The `gate-3b` tag closes Gate 3 on local runtimes. The recoverable
`gate-3b-core` tag records the initial on-chain implementation.

| Check | Observed result |
|---|---|
| `pnpm verify` | PASS. 12 Python tests, 9 Rust tests, 26 TypeScript settlement cases, 5 replay/keeper tests, 4 LiteSVM tests, 1 combined Agave test and the Playwright smoke |
| Anchor artifacts | PASS. Both SBF builds compile with generated JSON and TypeScript IDL. The default artifact rejects fixture market initialization |
| Default SBF oracle | PASS in LiteSVM. Authenticated source binding, freshness, exact unequal-duration TWAP, WARMUP, ACTIVE, REDUCE_ONLY, HALTED and three coherent observations for recovery |
| Registered market | PASS. Dual-authority initialization and publisher checks in Agave. LiteSVM exercises authenticated depth, the 10x cap, and publisher conflict rejection at an otherwise valid KO |
| Sessions and custody | PASS in LiteSVM and Agave. A→revoke→B→A, replayed authorizations and generations, expiry, wrong signer and account substitution, withdrawal denial, budgets, order/scope bounds and late-failure rollback |
| Keeper and browser | PASS. Fixture CAP and KO, live-path KO on the local clock with simulation before submission, and browser revocation with an ephemeral test wallet signing a real Agave transaction |
| Solana Developer MCP | `program_autofixer` returned zero issues and suggestions for the four modified oracle, session and trading modules |
| Credential and custody checks | PASS. Credential pattern scan of source and client assets, unchanged Rust payoff and risk-tier calculations, unchanged Program ID and original PDA seeds |

Measured LiteSVM peaks in the verification run, in compute units.

| Instruction | CU |
|---|---:|
| Update price with full history | 61,915 |
| Open registered position | 105,064 |
| Close registered position | 97,391 |
| Settle registered position | 101,107 |
| Open delegated fixture position | 66,886 |
| Close delegated fixture position | 60,213 |

Feed allocation is 2,256 bytes, source configuration is 147 bytes, and a
session grant is 132 bytes. The rolling keeper queue is bounded, indexed by
confirmed events and reconciles current accounts with backoff. Its caller
supplies the transport and startup positions.

The [invariant matrix](../INVARIANTS.md) and [risk model](../RISK_MODEL.md)
identify evidence and the source trust boundary. Gate 4 must verify the
external adapter and actual market data. Helius and OrbitFlare remain
deferred. No Devnet deployment was performed in this gate.
