# Gate 4D — Liability-first high-leverage candidate

**Decision:** retain Gate 4C for live marks. Accept the version 3 candidate for local simulation and review it for a Devnet test with a dedicated replay publisher and an explicitly funded, finite loss budget. No market is cleared for production high leverage.

## Admission and exposure

Every position still reserves `R = 4 × margin` lamports, using Gate 4C's existing payoff. For LP capital `V`, market budget `B`, accumulated gross LP-funded profits `S` and total outstanding reservations `Q`, admission requires:

- `Q + R ≤ min(floor(0.60 × V), B − S)`, with checked integer arithmetic. Both directions add their full reserves. User count and market imbalance cannot net them.
- The existing quote, collateral, fee, notional encoding and intent constraints all pass. No separate per-user sizing rule.
- The authorized feed is fresh and active. The leverage ceiling is `min(global, market, 100, floor(2500 / max(1, E)))`. `E` is the largest of observed consecutive variation over the 300-second window, latest reported volatility, current spot-to-fast deviation and fast-to-slow deviation, rounded conservatively. At 25x, 50x and 100x, the proxy must be at most 100, 50 and 25 bps respectively. The pilot allocates 25% of margin to this price-error sensitivity. The proxy is a throttle for synthetic inputs. Its historical value cannot bound future errors or certify a live price.

A single envelope PDA seals the global loss limit. Admin and risk must co-sign irrevocable market allocations, and the admin transfers at least the allocated amount into each new market's isolated LP vault as part of initialization. 60% is the previous V2 high-tier utilization ceiling retained as a pilot parameter. It also limits one favorable 1% directional move at worst-case 100x to at most 15% of current LP equity and 25% of the unspent market budget. A 4% move at 100x can consume an entire directional reserve. At 25x and 50x the corresponding CAP moves are 16% and 8%. Calculations bound gross LP outflow before fees.

On settlement, `Q' = Q − released` and `S' = S + max(0, PnL)`. Positive LP-funded PnL is bounded by the released reserve. Thus `S' + Q' ≤ S + Q ≤ B`, including two-sided books and repeated winners. LP equity also decreases by at most the released reserve, which preserves the 60% outstanding-reserve ratio after settlement. A failed settlement rolls back the counter and transfers. Fees use the existing fee vault and keeper rewards come from the trader's post-fee payout on KO. Losses, fees, withdrawals, deposits and new traders cannot restore spent budget. LP redemption remains gated on a flat book. The sealed envelope permits no reset or reallocation and provides no protection against a trusted upgrade authority replacing the rules.

The existing 85% KO rule and 6/6 bps fees remain. At 100x, open and close fees are about 6% of margin each, and the adverse KO threshold starts near 79 bps under ordinary rounding. Settlement uses the authenticated mark at settlement. The keeper can settle CAP or KO once it has a usable mark, and a stale or halted feed delays execution.

## Alternatives and sizing

| Approach | Result for the pilot | Remaining tradeoff |
|---|---|---|
| Fixed depth tiers, pool-based notional and LP/OI ratios | Retain for Gate 4C. At 100x one empty-book order with 1/10/100 SOL margin needs 400/4,000/40,000 SOL directional depth under `N ≤ D/4`, plus 50/500/5,000 SOL LP under `OI ≤ 2V`, before checking stricter tier floors. | The same exposure may have different LP liability and nominal-to-depth serves as a price-integrity proxy rather than a custody invariant. |
| Continuous margin sizing on weaker simultaneous depth | TROLL's observed weakest 3.922524859 SOL would allow at most about 0.009806312 SOL margin at 100x for an isolated order, even before the tier floors, caps and other constraints. At 90% depth loss, that drops to 0.000980631 SOL. | Helps scale openings with liquidity but cannot establish the cost of manipulating either venue. |
| Liability-first reserves plus a lifetime loss envelope | Selected for the replay pilot. Use all directions' liabilities, a 60% capital ceiling and the non-recyclable budget. Nominal capacity derives from liability, leverage and the existing numeric domain. | Full prefunding and the gross loss limit bound subsidy exposure. They leave price integrity and LP profitability unproven. |
| Matched flow or externally hedged net exposure | Deferred. | Reducing collateral safely requires firm fills, hedge liquidation and asset-custody rules. Neither netting nor an external hedge was assumed. |

For an empty book with enough allocated budget and an eligible synthetic price, the maximum margin at each of 25x, 50x and 100x is 0.015, 0.15, 1.5, 15 and 150 SOL for LP books of 0.1, 1, 10, 100 and 1,000 SOL respectively. The table isolates reserve capacity. The global budget must cover all allocations and trader funds must cover collateral plus fees.

| Margin (SOL) | Maximum payout from LP (SOL) | Minimum LP equity (SOL) | Notional at 25x / 50x / 100x (SOL) |
|---:|---:|---:|---:|
| 0.001 | 0.004 | 0.006666667 | 0.025 / 0.05 / 0.1 |
| 0.01 | 0.04 | 0.066666667 | 0.25 / 0.5 / 1 |
| 0.1 | 0.4 | 0.666666667 | 2.5 / 5 / 10 |
| 1 | 4 | 6.666666667 | 25 / 50 / 100 |
| 10 | 40 | 66.666666667 | 250 / 500 / 1,000 |
| 100 | 400 | 666.666666667 | 2,500 / 5,000 / 10,000 |

A possible first Devnet replay configuration is **0.1 SOL LP, 0.04 SOL lifetime risk**, at most **0.01 SOL margin** in an empty book. An 8 SOL LP book with a 4 SOL budget could fit one 1 SOL margin order. A 10 SOL margin order needs at least 66.666666667 SOL LP and 40 SOL of unspent allocated budget. Simultaneous orders require the sum of their full reserves. These configurations are arithmetic examples and require separate funding approval.

## Live qualification

Version 3 sets a distinct authenticated source identity and deliberately consumes **synthetic replay only**. Blueprints for live eligibility must bind independent venue/mint/vault identities and collect coincident observations, replay dislocations and withdrawals, prove behavior on source loss and bound net manipulation cost under directional stress for the admitted size. Multiple RPCs for one market share that market's price risk. Distinct venues can still move together because of arbitrage or common liquidity control. The sampled TROLL window was 301 seconds, with 41 bps secondary moves, 19 bps disagreement and only 3.922524859 SOL of minimum weaker depth. Even if 41 bps were the full uncertainty, the formula would cap it at 60x arithmetically. It does not establish a positive manipulation-cost floor or even permission for 25x. Obtain longer joint observations, measure independence and assess LP subsidy, slippage and KO tails before any live approval. [Gate 4D market evidence](GATE4D_FINDINGS.md)

## Account compatibility and recovery

- The Program ID remains `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM`. The version 3 market PDA separates the pilot from the version 1 Gate 4C market, vaults and feed. Existing discriminators, field sizes and instruction schemas remain compatible. The only new accounts are a 24-byte envelope and a 56-byte market budget. Pilot trades append the canonical budget PDA and mark it writable only when settling. The pre-existing PriceFeed spare byte distinguishes replay from live.
- With the pinned Gate 4C toolchain and Node/pnpm, run `pnpm build:program && pnpm build:pilot && pnpm test:pilot`. The first build reproduces the original Gate 4C binary from the fixed reviewed source, with its original hash check. The pilot binary is under `target/gate4d`, and the separate exit binary is under `target/gate4d/exit`. Verify each ELF, SBPF version, SHA-256 and the additive IDL before reviewing an upgrade.
- For any future, separately authorized Devnet upgrade, re-read the genesis hash, existing ProgramData, exact deployed bytes and upgrade authority in Codespaces. Retain the known-good ELF and exit ELF. Quote fees and rent with the live Devnet RPC before allocating a dedicated, resumable buffer. Reconcile and hash its complete payload, check whether ProgramData needs extension, and simulate the exact upgrade against the confirmed buffer before signing. Preserve the original Program ID, upgrade authority and other operational roles. Loader upgrade keeps Program accounts and rewrites only ProgramData. Keep replay deployment outside the Gate 4C deployment wrappers, which pin its original ELF and expected ProgramData length. [Solana loader and upgrade documentation](https://solana.com/developers/docs/core/programs/program-deployment)
- Keep new markets paused until the operator confirms the sealed envelope, canonical PDAs, custody balances, valid 30/300 second coverage and source separation. Use the SDK replay publisher only for the pilot and a different trader and keeper. Record confirmed deposits, both trade directions, CAP/KO and withdrawal receipts. A live smoke or UI upgrade is outside this candidate.
- To stop, pause pilot books. Use the exit binary if further admission must be disabled program-wide while preserving counters, replay and settlement. Resume a healthy authorized replay to settle existing obligations, reconcile locks, OI, reservations, both budget counters and vault balances, then withdraw free balances through normal owner paths. Before restoring the original executable, verify **all version 3 books are paused and flat and all pilot balances are reconciled**. Keep version 3 inactive on the old executable and retain the envelope and its allocations. The original executable predates budget accounting. LiteSVM rollback zero-pads the smaller ELF in the extended account. A runtime with automatic resize may restore the exact original length. Verify the full original hashed prefix and any zero-only tail. Gate 4C's original exact-length preflight refuses an extended account and remains fail-closed. Never close the program or change its authority to roll back.
- Read-only Codespaces command after building: `node scripts/gate4d/preflight.mjs`. It uses the public Devnet endpoint, performs no signing and reads no credentials. At slot 528972081, the original ProgramData and upgrade authority matched. Automatic resize on upgrade was active, and the removal of explicit extension was inactive. The 55,072 additional bytes imply a buffer rent of 1.792377675 SOL and an incremental ProgramData rent of 0.141810400 SOL. A conservative peak of 1.934188075 SOL before fees is 0.676396425 SOL above the observed payer balance. Even the buffer alone exceeded the payer balance. Recompute before an authorized attempt. Deployment, fees for a signed upload and live activation remain pending. [Public preflight receipt](evidence/gate4d/pilot-devnet-preflight.json)

## Verification

`pnpm test:pilot` passed all four tests, with multiple successful and rejected transactions in the trade integration test. The candidate bootstrapped independent books, opened and closed both directions at all three target leverage levels and handled 0.001, 1, 10 and 100 SOL margins across the scenarios. It held 480 SOL of open reserves across two traders and both directions, blocked concurrent additional risk and paid a 400 SOL gross CAP while preserving the remaining reserve and budget. A separate KO paid the expected 0.01 SOL keeper reward. The test checked vault conservation, cumulative positive gross PnL, capital withdrawals, independent market caps, replay isolation, bad accounts, failed-publisher attempts, stale/halted sources, recovery, and rollback after a subsequent failing instruction. LiteSVM also exercised actual loader extension and upgrades from Gate 4C to pilot to exit and back, including byte and authority checks. A separate in-memory executable replacement proved the exit binary can drain open positions while refusing admission.

| Verification | Result |
|---|---|
| Python reference | 16 passed, including four pilot cases and 32,768 exhaustive small reserve transitions |
| Rust library, math and layouts | 9 passed |
| Golden SDK/payoff vectors | 26 passed |
| Deterministic replay | 5 passed |
| Feasibility research | 6 passed |
| Live-service and deployment regressions | 34 passed with Gate 4C pinned ELF |
| Baseline SBF integration | 5 passed |
| SDK and web typecheck, web build, Playwright scaffold | Passed, 1 Playwright test |
| Agave validator tail of `pnpm verify` | Cloud startup blocked by `io_uring_supported()` and the sandbox file-descriptor limit. Full verify did not pass. |

One final LiteSVM run measured 89,653 CU for open, 84,085 for close and 84,861 for keeper settlement. Anchor PDA work varies by sampled addresses. Account lengths measured 24/56/2,256/153 bytes for envelope/budget/feed/book. The Gate 4C ELF remains 640,832 bytes with its deployed hash. The 695,904-byte pilot, 687,408-byte exit and additive IDL have recorded SHA-256 hashes in the preflight receipt.
