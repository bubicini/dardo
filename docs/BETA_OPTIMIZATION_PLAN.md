# Dardo Beta — editable optimization plan

Decision draft, 6 Dec 2026 18:12 Mexico City. Owner review required before architecture changes, additional provider methods, new spending, governance or chain writes. Preserve Alpha 2115df3, actual Devnet evidence checkpoints 9a0f408 and a373536, and Beta pre-plan HEAD 006d0d3. Submission and demo runbook are living Markdown, not frozen deliverables.

## Verified baseline

- Public R07 Alpha is a browser simulation, not a live release. Beta has two actual 100x CLAUDIA cycles (long and short), each 0.05 test SOL margin / 5 SOL notional. Four finalized receipts and stopped-flat reconciliation: 51.005898968 test SOL shared capital, zero unresolved rows/exposure. Exact receipts in BETA_DEVNET_EVIDENCE.md; instruction labels on short require decoding.
- Gateway wallet-first signed transaction, bounded reviewed fee and instruction integrity; Solflare confirmed on actual pilot, Phantom alternate owner not allowlisted. Review TTL 20s, inventory polls 15s, pending receipt polls 3s, inventory stale at 35s. Device-local receipt history is not indexed settlement history. R07 parity/scroll browser acceptance pending; web typecheck passed at 40f98bb.
- Oracle authenticated updates, 30/300s TWAP, ordering and 10s max gap, explicit readiness, durable intent, bounded same-packet recovery. Captured long Active sequence max gap7s; short max gap8s, no reset in supplied segment, 38 Active/3 Reduce only/23 Warmup assessments, leverage fluctuated. Still coupled to finite lease, shared reads and process lifecycle; no sustained 100x uptime claim.
- Keeper scans markets, validates target state/deployment, signs and simulates eligible settlement, durable intent before send, reconciles pending. Local compiled-program liquidation evidence, but zero live V4 keeper execution attempts in accepted pilot. Current runtime rotates markets, waits 2s after tick, and one pending receipt gates subsequent execution. Protective continuity/expiry and crash recovery remain critical gaps.
- Native indexer has own receipt decoder, source revision pins, migration proof, CPI amounts, block ordering, SQLite WAL/event keys, persisted cursors, cached snapshot/SSE fan-out. Current pilot cache-only; maintenance separate under locks. At 03ace8f: 18 pages, 270 admitted calls, 40.603s, 6 events, only 1 extra 5-minute candle (4/9/11 total per market); all headPending, gap and history incomplete. This is not a general throughput benchmark. Source page size12, individual getTransaction and getBlock ordering; verify boundaries and unknown layouts remain necessary. Current docs/RISK_MODEL.md describes older V2, not normative V4 pilot settings.

## Priority plan before submission (proposed)

| Gate | Scope | Acceptance / stop |
|---|---|---|
| P0A preserve + baseline | Freeze proven code references; aggregate readiness, receipt and latency metrics from existing logs; update version-aware docs | No repeat of accepted trades; explicit rollback; report what is not measured |
| P0B terminal | Exact approved R07 components, scroll, market sorting, images when authentic; session reuse per owner/origin; render cached data with freshness; immediate pending state, one signature per trade; typed actionable errors | Typecheck + browser smoke at desktop/mobile, no extra wallet signature per trade, no duplicate submit, cross-owner/mint rejection, no fabricated PnL/history |
| P0C native index | Evaluate same Helius historical full receipt pagination and bounded prefetch against current 12-row individual path; preserve decoder, proof, canonical ordering, cursor/audit atomicity; recent verified range independently of old gaps, explicit gaps, no external OHLCV | Compare same fixed finalized range: exact decoded events/amounts/order/OHLCV and exclusions; measure requests, credits, bytes, wall time; reject if parity or governor fails. Keep old route fallback. Do not claim complete history. |
| P0D operational hardening | Split publication cadence from inventory/readiness polling; prioritize protective RPC; bounded status push with polling fallback; add deterministic fault/restart/lease tests; plan separate protective authorization and service supervisor | No new openings on unhealthy feed; no duplicate sequence or settlement; expired opening lease must not strand positions; only deploy independently scoped service once lifecycle proven. No unsafe automatic restart or signer changes. |
| P0E acceptance + delivery | One grouped test batch and bounded runtime only if authorized/needed; validate corrected UI, chart and receipt history. Existing four receipts suffice if candidate not accepted. | Code cutoff Monday 16:30 MX; revert/reject candidate on failure; do not re-run warmup indefinitely. Record public Alpha and verified Beta evidence. |

## Time budget (Mexico City)

From Sun 18:12 to Tue 15:00 =44h48m; internal deadline Tue12:00 =41h48m. Official https://hackathons.solana.com/hackathons/perps-and-prediction-markets (Dec8 16:00 ET). Plan, not a promise or background schedule.

- Sun18:12–22:30 (4h18): P0A/B and native data design/benchmark fixtures; scope strictly bounded.
- Sun22:30–23:30 (1h): edit pitch/README/evidence; Sun23:30–Mon07:30 rest (8h).
- Mon07:30–12:00 (4h30): P0C implementation/parity benchmark and P0D focused local hardening.
- Mon12:00–13:00 (1h): break.
- Mon13:00–16:30 (3h30): grouped acceptance/rollback, one optional private Devnet session; freeze candidate at 16:30.
- Mon16:30–20:00 (3h30): video/architecture/README/public links and final pitch.
- Mon20:00–21:00 (1h): initial submission by owner; verify it.
- Mon21:00–23:00 (2h): only bounded corrections if justified, no speculative feature additions.
- Mon23:00–Tue07:00 rest (8h).
- Tue07:00–09:00 (2h): final fixes/verification; Tue09:00–12:00 (3h): finalize assets and submission edits.
- Tue12:00–15:00 (3h): contingency; no new architecture.
Core development window 12h18m, optional bounded corrections 4h, delivery work 8h30m, breaks/rest17h, contingency3h. Adjust based on actual progress; never sacrifice initial submission.

## Production direction (not hackathon acceptance)

1. Maintain one R07 terminal and wallet-first execution. Public wallet admission needs abuse protection, isolated sessions and quotas, multi-user receipt recovery and security tests; no public exposure of original private runtime. Finalized settlement indexing with actual fees, PnL and history.
2. Separate durable oracle and keeper service lifecycles from opening lease, web and chart workers. Independent scoped credentials, health, supervision, graceful shutdown, alerting, rolling deployment, tested recovery. No service restart should manufacture missing observations or bypass TWAP. Keep honest stale/reduce-only behavior. For sustained source failures consider independent verified source redundancy and safe emergency close policy only after economic review.
3. Separate market discovery, observation, execution admission and 100x eligibility. Native catalog/metadata, shared OHLCV, recent-range and historical backfill queues, Helius filtered transaction/account streams with replay and finality reconciliation, durable cursors, cached browser fan-out. Keep existing decoder and native indexer, no third-party candle provider in Beta. Proposed existing-provider enhanced methods require measured credit cost and owner approval. SQLite sufficient for current pilot; storage migration only with measured need.
4. Scaling: 100 markets / 5.5s =18.18 updates/s if one transaction each, ~47.1M updates per 30 days, before retries and other services. Helius advertised Developer 50 RPC/s and 5 sends/s; current architecture cannot scale linearly. Study safe bounded batching, market activity tiers (without weakening safety), shared account reads, sharding, dedicated services and sustainable spend. Do not infer actual fees or monthly bill without measurement.
5. Keeper: event-driven candidate queue indexed by market/position, dedup and bounded concurrency across independent targets, prioritize risky positions and recover unresolved receipts; reserve protective budget ahead of openings. Local fault injection, then isolated Devnet keeper lifecycle with explicit consent. Never force liquidation on stale mark.
6. Commercial readiness: economic stress/calibration on independent market data, depth and leverage limits, profit reservation and LP solvency (no unlimited payout promise), funding/fees and liquidator economics, multi-user load, security audit and fix verification, disaster recovery, staged capital-limited rollout, legal/compliance review. No promise of public Mainnet readiness by hackathon deadline.

## Proposed metrics (targets, not measured results)

- Terminal cached first usable state p95 <1s on representative device/network, market switch cached p95 <300ms, immediate feedback <100ms, prepare p95 <1s excluding wallet prompt, submitted state p95 <2s after signed payload under healthy network; separate confirmed/finalized latency, no false success.
- Oracle: per-market publication gaps p95 <=7s, no >10s in bounded healthy run, 30–45min candidate soak, 24h+ production soak; measure source/chain/readiness latency, gap count, retries, finality backlog, stale time, availability and 100x eligibility separately. Long outages must still fail closed.
- Keeper: detect eligible protective action p95 <=2s target at small load, submit p95 <=2s after valid quote/signing under healthy RPC, no duplicate settlements, restart reconciliation proven; do not equate submission to finalization.
- Index: deterministic event/candle parity, credits per 1k verified receipts, bytes, time-to-recent-history, lag, gap coverage, 250 viewer fan-out with no proportional upstream reads, then 10/50/100 market load model. Improvement goal >=3x lower wall time on fixed-range test without increased per-event cost or loss of proof; not a guaranteed gain.

References: Helius pricing https://www.helius.dev/pricing ; enhanced WebSockets https://www.helius.dev/blog/laserstream-websockets ; historical RPC https://www.helius.dev/historical-data . Current account entitlements/usage, actual Codespace hours and Codex quota not independently checked. Do not add services or spend without review. All submission drafts remain editable. This is a source/evidence audit, not an independent audit or performance test.
