# Gate 6B.2 — Explicit profit reserve and independent gross census (candidate)

Owner requires commercially meaningful position sizes and very high upside, broad graduated markets starting at USD10k where economically sustainable. No claim of unlimited solvency, source approval, or live 100x. Base exact 633d6a6c75f9fa4968ea5874dd1b51cf55b62abc includes inventory and capacity-v2; Gate6B local b55a671 remains missing. Code candidate branch review/gate6b2-profit-reserve; executable HEAD 2a8977f67714ccbd30a16b5b2ccd74a7cbc9569a. No Codex, CI, chain writes, main changes or paid services.

## Owner evidence

At 633d6a6 all8 Node tests PASS including 6558 eligible arithmetic cases, persistent 301-row SQLite inventory. GATE6B_BUNDLE_REQUIRED; neither known Codespaces checkout contained b55a671. Restore exact original bundle from Codex task artifacts, do not reconstruct or force push. New finalized context477493304, Pump slot477469970 payload ab497fa0c0194a80337ac4fe532753e5a363ff451d5278077782e07f9cb25bfe, PumpSwap slot477469907 payload f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e, same ProgramData and authority. Both changed from previous accepted ELF; guard correctly blocked before inventory. 14 calls/credits, remaining9950442 local estimate. Public official docs repo latest checked commit e244b35ba70864c029411e81ed1bbd4dee4d2926 November27 2026, no newer official IDL identified as of review. New executables NOT approved for pricing or receipt decoding.

## Code

76c157c: new on-chain initialize_profit_policy (admin+risk both sign, market paused and empty, separate canonical PDA, immutable per-position maximum/total reserve limit <= current capital), open_reserved_position (owner signs exact SOL reserve, policy bound to market, actual projected book.reserved constrained by policy), Position::new_reserved/restore. cap=0 is internal marker for explicit SOL reserve on position only, not unlimited, book terms/legacy cap remain 4. Existing account sizes unchanged. Legacy owner and delegated opens unchanged; new reserved open owner-only; existing close/settle restore immutable stored reserve and preserve loss bound and conservation. SHORT explicit reserve <= notional; checked payout overflow. Actual existing risk leverage_limit, per-trade notional/OI/depth and signed single-source cap remain unchanged. Policy total is checked at new route open; legacy route remains governed by original risk rules, not this additional policy. No new position can execute on deployed ELF; new route is not wired to transaction-capable terminal/gateway and candidate IDL not yet regenerated in repository. SDK quote supports explicit reserve; keeper reads immutable reserve; terminal state exposes only on explicit positions. R07 design unchanged. No claim of economic manipulation resistance.

e11e66b: read-only gross census against new exact observed ELF pins, distinct from old reviewed shadow and approved live pins. Validates historical canonical pool header prefix, PDA and SPL WSOL vault identity, lamport backing; records only gross WSOL balance, not price, net reserve, virtual semantics, true TVL or trading eligibility. Separate SQLite with persistent paginated cursor, dedup and top100 refresh; up to10x500 accounts default, max500 metered requests; optional up to1000 hints. If upgrade changes again fingerprint and stop. Scope limited to matching historical prefix, no completeness claim for all markets. New modes require separate reviewed adapter and real receipts. No live worker changes here.

6373011: capacityV2 research model now supports absolute profitReserve with existing hypothetical notional/stress/OI/LP limits and short natural bound. Always executionAuthorized=false. Example assumed 1000 SOL LP, 200 SOL profit reserve, 100 SOL nominal, 1 SOL margin, 100x, 4% shock and 10 SOL scenario budget; may pay 100 SOL gross for +100%, 200 SOL max for +200%. Such capital and source eligibility are not demonstrated in live market. Not a genuinely unlimited perpetual: finite reserve cap remains, higher capital use competes with available OI; unlimited upside requires matched counterparties/insurance/funding/ADL architecture or explicitly contracted risk treatment, no hidden haircut.

1c40b4e/032b463: new opt-in LiteSVM integration test with isolated generated IDL and fixture ELF, dual authorization, invalid reserve/short, 100x fixture, 100 SOL realized PnL, price gap capped at 200 SOL, conservation of 510 SOL vaults. NOT executed by supervisor. 2a8977f retains legacy terminal position object shape. No on-chain upgrade, no activation.

## Verification and owner command

Supervisor ran byte-identical quote.ts blob57c6c1392e37e3588995edb72df7c823a093d610 and profit-reserve.test.mjs blob576b3aed63bde32a2941a4cef4ba224a519d8f56 in Node22.16: 3/3 pass, 20,000 synthetic conservation cases. Updated capacityV2 blob0cb1c873f572002be2bd1c61a0b7d7eeda3e0736 5/5 PASS, 6558 eligible from10k previous deterministic cases plus explicit-reserve test. No Rust/Anchor/installed Solana deps or Helius secret in supervisor container. Candidate Rust/SBF/IDL/LiteSVM and gross census tests remain unexecuted, not acceptance. Run existing Codespaces clean exact executable HEAD; do not overwrite accepted deploy ELF or committed IDL:

```bash
(
set -euo pipefail
set +x
cd /workspaces/dardo-gate5e
test -z "$(git status --porcelain)"
git fetch origin review/gate6b2-profit-reserve
git switch --detach 2a8977f67714ccbd30a16b5b2ccd74a7cbc9569a
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
node --experimental-strip-types --test tests/market-data/profit-reserve.test.mjs tests/market-data/capacity-v2.test.mjs tests/market-data/inventory.test.mjs
if DARDO_CENSUS_PAGES=10 NODE_USE_ENV_PROXY=1 node services/market-data/gross-census-cli.mjs; then
  echo CENSUS_RUN_COMPLETE
else
  echo CENSUS_RUN_BLOCKED
fi
export RUSTUP_TOOLCHAIN=1.89.0
cargo test --locked -p adaptive-perps --lib math::pnl::tests
OUT="$PWD/.dardo-data/profit-review"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_PROFIT_IDL="$OUT/adaptive_perps.json" DARDO_PROFIT_FIXTURE_ELF="$OUT/adaptive_perps.so" node --test tests/integration/profit-reserve.test.cjs
)
```

Do not call this full acceptance. Pending exact Gate6B recovery, reviewed new Pump/AMM compatibility (and additional sources/modes), live adaptive risk and manipulation calibration, generated IDL and transaction builder/gateway/UI route review, actual Devnet multi-market activation, public services and indexer, final QA/submission. No mainnet writes. No new Codex development.

## 2026-12-04 — Owner real census PASS, candidate integration and governed adaptive risk

Supersedes the earlier candidate command and prior description that reserved opens still use legacy depth/4. Owner at exact2a8977f: 14/14 Node PASS; upstream new fingerprints stable context477497891. Gross census read-only PASS for 10 pages: scanned3118, measured1984, rejected1134, distinct1992 including hints, cursor9UHWCFKzRNYGE8pW8pjQ2695CSFHkWhhZcgRoT1hdhv, incomplete prefix scan. Top100 refreshed: TROLL13193.969527722 gross WSOL, CLAUDIA3444.575571102, NIO1149.144944285, POIS971.217397744, JESUS568.812772713, LEVER329.554752792, JIMMY262.371700601, SNOWBALL218.829239619. 19 top rows >=100 SOL. Not net liquidity, authenticated price, migration or eligibility. Eight of nine priority hints measured, OPCAT invalid-inventory-account. 93 calls, estimated9950349 credits remaining. Rust verification did not start: cargo command not found. Prior continuity had same PATH issue; reuse installed host Rust and SBPFv3 toolchain, no installation or deployment unless separately necessary.

Owner requests reserve remaining30% weekly Codex only indispensable inaccessible-environment tasks and final audit. Original Gate6B exact b55a671 not in remote or either Codespaces repo; recovery-only Codex Low prompt sent to owner, request original task to publish exact ref or attach verified bundle, no reconstruction. No new Codex development performed by supervisor. Work remains based on accepted remote code, not recovered multi-market branch.

Candidate changes (review/gate6b2-profit-reserve, exact executable HEAD 032f3b5677dd18d75fc8a128003fce3d3b3f392e):
- 1b5c606: SDK owner-signed absolute reserve opening wire, canonical ProfitPolicy read, browser review/refresh/recheck and server packet reconstruction, suspension and receipt verification. Feature off by default; enable server DARDO_EXPLICIT_PROFIT_REVIEW=1 only for isolated candidate review after actual policy initialization and upgrade authorization. Legacy positions retain semantics. Empty paused market conversion sets book terms.cap=0, preventing old open/old delegate bypass. Conversion is exclusive and immutable in this candidate; no live policy update/reversion instruction yet. No changes to R07 layout, owner review explicitly shows reserve.
- c766b8e: separate ProfitLimits account stores absolute position/aggregate reserve, max position notional, gross OI, skew, min depth/age, volatility, leverage and reserve utilization. Dual-authority initialize, paused empty book, cap<=global/book cap, total reserve<=LP capital. Actual candidate Rust adaptive_allowed for explicit opens removes depth/4 and fixed tier depth floors, uses explicit governance limits plus current depth >= min, existing leverage-specific age/vol/utilization ceilings and source/global/market cap. Legacy risk unchanged. UI mirrors live 5/10 tier math; explicit review frozen reserve must remain available at recheck. No deployed cap changes: authenticated live SourceConfig and UsableMark still hardcap10, fixture source100 only. No policy is proven safe just by code: actual manipulation calibration, verified price sources and dynamic risk control before activation.
- dd95271: risk-envelope.mjs research-only calculator from independently attested synchronized two-source series (caller must establish provenance, distinct strings do not establish independence), max observed disagreement + explicit buffer, assumed entry/exit roundtrip error, bounded aggregate OI scenario loss, position notional and reserve ceilings, fee-adjusted KO headroom. 3/3 local Node22.16 tests PASS, exact Git blobs 0e9905fc6faf822a83c1f7640a740f92f02298e5 and 13317069af70e2d31669ec4db91cf117750e4ff8. Example synthetic 61 samples, 1bp observed disagreement +4bp buffer =>11bp round-trip stress; 100x adverse KO threshold79bp with 6bp close fee and85% margin loss. At 25bp buffer candidate100x blocked. Not actual upper bound on oracle error or manipulation cost; historical disagreement can underestimate correlated manipulation, zero-cost self-LP roundtrips or stale sources; cumulative repeated reopens, independent venues and circuit breaker still need full adversarial evaluation. No real two-source history available under new revision. No live high leverage authorization. This is a calibration tool, not completed empirical calibration.
- b52bf52: SDK init policy ABI builder, long reserve maximum available authorized amount (no new notional multiplier), short <= natural notional, review reserve highlighted. Added new terminal/gateway tests and candidate fixture check generated Anchor ABI/accounts exactly matches SDK for policy creation and reserved opening. All newly added Rust/SBF/SDK/gateway/terminal tests still pending real execution in Codespaces; no TypeScript typecheck run by supervisor (missing Solana dependencies). Generated IDL candidate not committed until build. New reserved route owner-only, legacy delegate disallowed on converted book; delegated absolute-reserve route requires separate signed reserve allowance and tests.
- 032f3b5: scripts/gate6b2-verify.sh reuses HOME/.cargo/bin, HOME/.dardo-toolchain-sbpfv3/bin and solana-release/bin, checks pinned versions, runs new tests and typecheck, Rust unit tests, isolated SBF fixture and generated IDL, LiteSVM integration with byte-for-byte ABI parity. No network/real signers/deploy; no prior census or14 Node rerun. If tool missing print TOOLCHAIN_MISSING and stop. Run:
```bash
(
set -euo pipefail
set +x
cd /workspaces/dardo-gate5e
test -z "$(git status --porcelain)"
git fetch origin review/gate6b2-profit-reserve
git switch --detach 032f3b5677dd18d75fc8a128003fce3d3b3f392e
bash scripts/gate6b2-verify.sh
)
```
Not yet full activation. Actual economic risk parameters cannot be established from gross census; independent sources, verified new PumpSwap layouts and source replay, cumulative stress, adaptive policy update/lifecycle, merge recovered Gate6B, generated IDL and production SBF/rehearsal/rollback, LP funding, hosting/indexer, final QA and owner-authorized Devnet deployment remain. Main and deployed contract unchanged, no approvals or new costs. Product goal $10k liquidity, meaningful size, broad current Trending, maximum safe leverage and high upside, not guarantee all tokens 100x.
