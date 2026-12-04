# Gate 6C — Consolidated candidate, reserve delegation, governed risk and dual oracle

## Accepted earlier evidence
Owner Codespaces exact 032f3b5677dd18d75fc8a128003fce3d3b3f392e: pinned Cargo/Rust1.89, cargo-build-sbf4.3.0, Anchor0.32.1 restored. 5/5 Node, SDK/web typecheck, 9/9 Rust, SBF fixture, generated IDL, 1/1 LiteSVM explicit reserve + ABI parity + >4x payout + gap cap + conservation passed, LOCAL_PROFIT_CANDIDATE_CHECKS_COMPLETE. Does not cover this new branch. Owner recovered Gate6B exact b55a671506f85dd87c298cffce9fb9c40ac9e270; remote verified via connector, no force. Prior Gate6B local tests as checkpoint, no second Devnet smoke.

## Candidate integration
- fc60764 resolves five overlapping web files using three-way line changes, explicitly scoped reserve opening and history by selected mint; 3352612 merges original Gate6B commit as second parent, copies all nonconflicting original blobs and combines source/worker changes. Both previous heads are ancestors (compare behind=0), no main changes. New branch review/gate6c-consolidated.
- d8e3146 and 944fb19 implement governance updateProfitPolicy (exact expected old limits, dual authorities, live tightening only, reserve ceiling >= outstanding liabilities, relaxation only empty paused book; immutable existing position terms). ReservedSession separate PDA keyed user margin + generation; owner explicitly signs max per-order reserve and non-revolving cumulative budget; old session grant still enforces margin, nominal, fee debit, expiry, generation, scope and count. New delegated reserved open consumes both atomically; owner may reclaim permit rent after expiry or revocation; SDK builders candidate ABI, tests added. Explicit owner check against oracle publisher, also delegate/keeper. Not exposed through browser session UX or gateway delegated routes, which still use owner-signed wallet flow.
- d65004d adds Helius-only independent-history-cli.mjs. Uses public Raydium CLMM address hints (TROLL DeNFmyYsMPyAcZx4NChYaU68zcqBQZuntQHwEyBrFE7f, CLAUDIA Cn3A8CjrTqbAZ9drYkE2KBkCdnorSNdCg4rrmjtWqF4j), derives canonical PumpSwap counterpart, checks owners/pair/legacy CLMM pool PDA/vault mint and owner, records gross balances not effective CLMM depth, saves finalized raw public receipts and identity evidence in new isolated .dardo-data/independent-history-* directory; 32 signatures per pool, hard180 governor calls, before/after Pump fingerprints and CLMM header only (not full CLMM ELF hash). Rejects unsupported pools, no external API prices, no claiming synchronized marks, coverage, price approval or execution. Actual data not collected by supervisor; no credentials. Hints from GeckoTerminal and DexPaprika, CLMM prefix from official raydium-clmm PoolState source. Need inspect actual receipts, verify updated upstream layouts and program revisions, reconstruct native marks and depth (CLMM tick traversal, no vault ratio), synchronize without forward fill or cherry-picking, quantify error and repeated extraction before authorizing. TROLL secondary published liquidity around $4.3k suggests much thinner than primary, not adequate evidence for 100x.
- fbf1643 candidate on-chain dual feed with new DualSourceConfig/DualPriceFeed PDA, requires dual governance, empty paused explicit-policy market, two distinct pool/program/publisher identities, 25/50/100 ceiling within global cap, nonzero reviewed evidence hash (not on-chain proof of actual independence), configurable 1..10bps disagreement ceiling. Both registered publishers sign exact same finalized-slot/time/sequence paired observations; uses conservative min depth and max volatility incl discrepancy, midpoint mark; disagreement recorded HALTED, existing freshness, cadence, TWAP, recovery. On-chain read_mark checks book cap>10 requires dual feed for live activation/open/close/settle; no single-source fallback even for closes. Fixture feed remains gated by fixture-only build. Existing live single-source cap10 unchanged. SDK SourceMode dual derives canonical feed, owner and delegated trade builders can select it; generated IDL needed to construct/init/publish dual instructions. Operational dual relay, keeper, state/gateway/UI high-cap routing still NOT implemented; never convert deployed market until they are. Two signers/venues not sufficient proof of economic independence; no authenticated Mainnet paired series yet.
- 881ecf3 tests dynamic policy tightening with existing reserve, delegation limits and revocation, synthetic dual source init/warmup, 100x open, invalid legacy feed, disagreement HALTED, recovery and close. Script compiles isolated production candidate and reports hash; optional Gate6B legacy fixture runs only if target/deploy ELF SHA matches deployed af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b; then build web. All new tests, Rust compile, generated IDL, production ELF and TypeScript build are UNEXECUTED by supervisor; no Codex used, no CI or deployment. Prior owner acceptance remains valid only for old SHA.

## Next owner action (read-only data and local compile)
```bash
(
set -euo pipefail
set +x
cd /workspaces/dardo-gate5e
test -z "$(git status --porcelain)"
git fetch origin review/gate6c-consolidated
git switch --detach 881ecf35784686049e6abcc93aaa937b213e25aa
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
node --check services/market-data/independent-history-cli.mjs
if NODE_USE_ENV_PROXY=1 node services/market-data/independent-history-cli.mjs; then
  echo HISTORY_CAPTURE_COMPLETE
else
  echo HISTORY_CAPTURE_BLOCKED
fi
bash scripts/gate6c-verify.sh
)
```
Return sanitized console output. Raw public receipts saved locally; need exact data for subsequent empirical analysis. No secrets copied. New deployment requires exact verified production ELF, regenerated committed IDL, review of source pins, rollback rehearsal, verified funding, no pending positions or transactions, and separately authorized Devnet signing. No live 100x claim. Deadline Dec8 noon Monterrey; conserve Codex for indispensable build/debug and audit.
