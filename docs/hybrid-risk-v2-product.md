# Hybrid risk v2 — product decision and upgrade acceptance criteria

Status: **design candidate, not active and not an authorization to upgrade**. The finalized Devnet pilot remains pinned to the existing ELF, policy and irreversible route marker. Do not pause the bucket, replace the deployed program, fabricate marks or bypass the deployed admission rule.

## Problem demonstrated
The active pilot has a global maxVolatilityBps of 25 and also uses the leverage tiers. At the observed 32 bps, its opening gate blocks even 1x while source depth is approximately 66.59 SOL and status is Active. This makes a memecoin-first 100x product impractical. The current source cap also falls to 10x outside a specially qualified 100x window. The 25 bps global cap is not a measure of the maximum possible loss or the authenticity of a mark.

## Product target
100x should be routinely available for qualified markets at a bounded size, not available only during unusually calm periods. Do not equate this with guaranteed 100x at arbitrary notional on every token. Normal price movements and an unreliable or manipulated price are different risks.

Candidate architecture:
- Separate market-volatility/risk-sizing measurements from the integrity and availability of the execution price. Preserve authentication, monotonic sequence, freshness, source identity, executable quote bounds, independent actor checks, and discontinuity/consistency checks. Genuine price movement is not by itself evidence of a bad price.
- Replace the blanket 25 bps opening veto with an explicitly versioned policy, rather than silently reinterpreting old account bytes. Permit low leverage when the mark is usable even in volatile markets; retain a fail-closed state if price integrity or collateral backing cannot be established.
- Make notional and immutable gross payout reserve the principal risk budgets at high leverage. Require prefunded reserve, protected floor, projected aggregate gross OI/skew, minimum margin and all existing checked accounting. Use stress/replay evidence to size positions. If a 100x request cannot fit, return a smaller eligible size or a clear rejection; never silently alter the signed leverage or profit cap.
- Assess the single-source 100x exception separately. Require adversarial source manipulation analysis, realistic depth/price impact, oracle update latency and independent source verification where possible. Removing a numerical volatility check alone cannot make an unsafe reference price safe.
- At 100x an adverse move of roughly 1% equals initial margin before fees; knockout may occur sooner. Bounded losses and reserved gross payout protect accounting, not execution quality. Display this clearly in exact review.
- Keep closes and permissionless settlements independent of opening admission where usable mark/price integrity permit. Ensure existing positions retain original terms across policy changes.
- Implementation must be additive and versioned, authorized admin+risk policy migration, compatible with existing marker, PDAs, liabilities, reserve accounting and program deployment/IDL pins. No legacy reactivation or automatic downgrade. Test and review before any new Devnet upgrade; never alter Mainnet.

## Required evidence before choosing constants
Replay actual historical market data and controlled SVM fixtures at 0.25%, 0.32%, 0.75%, 1%, 3%, 5% and larger jumps with ordinary trades, delayed updates, shallow pools, manipulation attempts and conflicting marks. Compare admission by leverage AND size; report percentage of eligible windows, forced liquidation frequency, reserve utilization, rejected unsafe sources and settlement/backing invariants. Test single-source and independent-source configurations separately.

Acceptance: 32 bps ordinary variation must not alone block 1x; target 100x small-size windows under credible source/collateral conditions, including above 25 bps; no 100x from stale/unauthenticated/unsafe sources; reject excessive projected exposure; preserve exact capped PnL, open/close fees, balances, rent and position terms; test long, short, matched and vault routes, close in reduce-only, keeper settlement and rollback on failed admission. Use deterministic fixture tests for stress and real Devnet for actual signed transactions, without manipulating the live publisher. No chosen higher threshold or upgrade is approved by this design.

## Candidate continuation — paired and vault parity
The V2 candidate now covers both vault and matched escrow paths. A pair consumes twice its notional from the aggregate stress budget; both leverages and both immutable payout caps must fit. A pure shadow evaluator mirrors the candidate checks and is explicitly non-executable. Its test fixtures are illustrative stress assumptions, not calibrated limits or source evidence. Existing V1 instruction call sites, source caps, account bytes, and deployed ELF remain unchanged. Next step: versioned governance/policy migration, Rust/SVM validation, verified source integrity and calibrated stress evidence before authorization. Never install shadow outputs into the execution gateway.
