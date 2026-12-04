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
