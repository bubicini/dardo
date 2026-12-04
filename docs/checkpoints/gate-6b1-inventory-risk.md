# Gate 6B.1 — inventory and adaptive risk candidate

Owner product requirement: prioritize current Pump.fun Trending markets, support graduated memecoins starting at USD 10,000 actual liquidity where source and risk allow, maximize safe leverage up to 100x. Discovery and listing are independent of authorization. No promise every token above the floor can safely support every leverage.

## Candidate implementation

Base 7404be05b9e03cad988bf58335415dc986e19226 (accepted Gate 6A docs). Gate 6B local b55a671506f85dd87c298cffce9fb9c40ac9e270 remains unpublished: not included in this branch; later integrate through reviewed non-conflicting merge. No main changes, no CI, no deployment or signing. Existing risk thresholds and signed source cap remain in force.

- f8dce43: metered read-only RPC allowlist for getProgramAccountsV2.
- d7bba33: inventory module, CLI, shadow risk and fixtures.
- 7e82632: exact observed PumpSwap revision guard on full review, cursor-cycle checks, directional OI/skew and age/vol/caps, diagnostic row bounds, database path separation.
- Native inventory scans PumpSwap pool discriminators, index 0 and WSOL quote at finalized commitment using paginated gPAV2. It validates canonical pool, creator, bump, mint and vault identities; reads pool and WSOL vault coherently in batches of up to 50 pairs; excludes accrued fees and does not count positive virtual liquidity. Persists opaque cursor and top200 candidates per pinned revision/page size after complete page. Short/empty pages with cursor do not end traversal. Top50 is a ranking of retained candidates, re-read before reporting, not an atomic exhaustive snapshot of the entire chain. No non-WSOL quotes or Raydium support added here. This preflight isn't yet integrated into the live catalog worker; completion is a one-sweep checkpoint, not continuous incremental ranking.
- Reads eight exact Solana mints observed on public Pump.fun Explore Trending 2026-12-04, plus operator-provided mints, before inventory. Hints are not authenticated price/eligibility inputs or production whitelist. Official page https://pump.fun/explore . Independent public benchmark https://dexscreener.com/solana/pumpswap/6h reports multiple active pairs with tens/hundreds of thousands of USD liquidity; not a dependency or authoritative source for Dardo. No claim those pairs all meet Dardo current requirements.
- Full review separates native snapshot/strict relay compatibility from raw reserve rank; uses existing migration proof lookup and reports actual reasons and proof status. CurrentDepthCap is only the depth component of the existing 5x/10x rule, not eligibility; no live volatility, continuous activity ranking, capital or executable registration proven by this CLI. Existing sourceEngine and approved strict relay are unchanged. New proof and inventory DB is separate from live market DB.
- USD floor uses diagnostic matched-value estimate 2*min(effective,physical)*reference USD/SOL. Requires explicit USD cents input; absence => unknown. Not an authenticated USD oracle or guaranteed exact TVL; real USD liquidity admission must use a fresh verified SOL/USD reference and both physical sides. For this preflight 6500 cents is illustrative, not a current execution price.
- New shadow-admission module removes fixed absolute depth thresholds ONLY for shadow analysis and retains per-trade N<=depth/4, projected gross OI, directional skew, reserve utilization (conservative 30%), profit cap, fees, existing tier ages/vols, source/market/global caps, and separate independent-source verification for >10x. Requires externally validated aggregate stress-profit budget and authenticated healthy source, otherwise all shadow tiers fail. Returns executionAuthorized=false unconditionally. No fabricated stress budget. Does not replace contract. In live protocol actual dynamic high leverage requires authenticated risk parameters, fresh sources, attack-cost vs aggregate extractable payoff stress tests, cross-language parity, local replay/settlement/keeper and reviewed upgrade if required. No automatic trading from USD floor.
- Mathematical limitation: at illustrative $65/SOL and matched $10k pool, usable quote ~76.923 SOL, depth ~0.376923 SOL; current N<=depth/4 means max notional ~$6.125, 100x margin ~$0.06125 before other constraints. At 2040 SOL usable quote, same cap yields notional 2.499 SOL and 100x margin0.02499 SOL. For product usefulness even the retained notional/OI rules need empirical calibration. For 100x at close fee6bps and KO85% of margin, adverse mark threshold is ~0.79% before rounding. A collateral reserve bounds insolvency from individual positions but does not prevent profitable oracle manipulation or repeated LP extraction.

## Verification

Supervisor executed byte-identical shadow-admission.mjs (Git blob dea70be2625d186bb41f18bb00eb0b8090c1e5af) under Node22.16.0: syntax, USD threshold boundaries, no execution authorization, missing stress/independent source, skew, and deterministic 19,990 eligible synthetic tier scenarios checked against projected OI, skew, reserve, stress and per-trade constraints. PASS. These are arithmetic checks only, not a replay or empirical proof of safe leverage. The container lacks private repo dependencies and npm DNS unavailable; actual inventory fixtures and real RPC run not executed by supervisor. No Codex task needed.

## Owner preflight (read only)

Run in existing Codespaces with Helius key, candidate pins and shared SQLite governor. Example 6500 cents = $65/SOL for diagnostic USD screen only; no execution dependency.

```bash
(
set -euo pipefail
set +x
cd /workspaces/dardo-gate5e
test -z "$(git status --porcelain)"
git fetch origin review/gate6b1-native-inventory
git switch --detach 7e82632a294fe1aa1dd6a9c879363c17fed19c59
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
node --test tests/market-data/inventory.test.mjs
DARDO_SHADOW_SOL_USD_CENTS=6500 DARDO_INVENTORY_PAGES=3 NODE_USE_ENV_PROXY=1 node services/market-data/inventory-cli.mjs
)
```

Default maximum 320 metered requests and 3000 conservatively estimated credits. Up to three pages of 500 plus batch reserve reads, exact Trending mint checks and shortlist migration proof. Persistent inventory checkpoint in .dardo-data/inventory-v1.sqlite, no live trading writes. If incomplete continue from cursor only when justified, not a blind retry. Return TRENDING_HINT, INVENTORY_PROGRESS, CANDIDATE, RANKING and USAGE_ESTIMATE. Source compatibility and risk calibration, authenticated USD price, real oracle and market registration are still blockers before high leverage can be activated. No claims of real second execution market or 100x.
