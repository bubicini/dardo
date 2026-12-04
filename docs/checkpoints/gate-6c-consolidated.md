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

## Owner exact881ecf3 — partial PASS; focused resume
Owner terminal: history blocked mainnet-rpc-rejected after19 calls, remaining9950330; no RPC method/code printed, no pair/receipt evidence, cause unknown. Node5/5, SDK/web typecheck, Rust9/9, SBF fixture compile and generated IDL passed. Extended integration failed line127, expected SessionError Limit for reserve21SOL versus20SOL owner permit, got Anchor InstructionDidNotDeserialize102, before handler. Prior statements in the same test including existing reserve settlements, SDK/IDL parity, policy tightening and stale/relaxation rejection, permit creation reached; whole integration not accepted; dual tests and production build not reached.
c662e26 candidate correction: remove redundant outer #[instruction(...)] deserialization from OpenReservedDelegated Accounts (nested OpenPosition already decodes nonce prefix); canonical permit seed uses stored permit.generation, with user margin identity and handler generation equality to signed generation AND current SessionGrant unchanged. This is a targeted likely macro prefix issue, not yet verified against exact generated expansion or runtime. No economics or consent relaxed, no test expectations changed. History diagnostic emits RPC_READ_BLOCKED phase, method, numeric rpcCode, public address/signature and numeric slice/context; no credentials, no blind pin approval; align receipt version request with existing sourceEngine maxSupportedTransactionVersion1. No known root cause of provider rejection yet.
Executable resume HEAD 1f5770713431c735232efa9f8eae0c4242bda033, script scripts/gate6c-resume.sh rebuilds changed candidate fixture and generated IDL only, reruns failed integration then outstanding consolidated regressions, production ELF build/hash and optional exact legacy deployed ELF Gate6B regression, web build. Prior 5 Node/9 Rust/typechecks not explicitly rerun. History diagnostic separate, not a new data claim. Owner:
```bash
(
set -euo pipefail
set +x
cd /workspaces/dardo-gate5e
test -z "$(git status --porcelain)"
git fetch origin review/gate6c-consolidated
git switch --detach 1f5770713431c735232efa9f8eae0c4242bda033
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
if NODE_USE_ENV_PROXY=1 node services/market-data/independent-history-cli.mjs; then
  echo HISTORY_CAPTURE_COMPLETE
else
  echo HISTORY_CAPTURE_BLOCKED
fi
bash scripts/gate6c-resume.sh
)
```
No deployment, CI, new Codex, paid spend. All original live dual services/empirical calibration blockers remain.

## Owner acceptance — exact 1f577071 (local candidate PASS, history partial)
Owner log 20261204-205814: GATE6C_FOCUSED_INTEGRATION_PASS, 181/181 Node consolidated regressions PASS (including 250 viewers zero provider reads, fixture p95 simulation166.82ms), legacy deployed V1 two isolated markets LiteSVM PASS, Next.js production build/type/lint PASS, GATE6C_LOCAL_CANDIDATE_COMPLETE. Candidate production ELF SHA256 6e08c1becf32f6ba4668ac78f9ee2e859ed3ac9af162465824901899ac455e80 at .dardo-data/gate6c-production/adaptive_perps.so. Prior 5 Node,9 Rust,SDK/web typecheck on881ecf3 cumulative. No deployment. Exact corrected instruction path, explicit reserve, policy updates, owner-scoped delegate, synthetic dual100x, halt/recovery and no legacy fallback accepted locally. Preserve candidate ELF and generated IDL; no rerun of passed checks without changed code/regression.
Real read-only history partial success, 81 calls, est9950249 remaining. Pump/PumpSwap new fingerprints unchanged, CLMM ProgramData HzD2cCXXT3UQNjMMY6kDv9w6gZ9qquSdfoGXrLL3LXx slot459932378 authority FytDrVzDybM1TwFQPGb8qaxZR7dBCzNeqT3vtQsceZQK (header only). Capture .dardo-data/independent-history-lKiaTs: TROLL PumpSwap pool4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama 25 kept/32 listed,1 missing, min1796417272 max1796417617 grossQuote13190531433258; CLMM DeNFmyYsMPyAcZx4NChYaU68zcqBQZuntQHwEyBrFE7f 13 kept/32 listed,8 missing,min1796400846 max1796417273,grossQuote5344863336. One second overlap only. CLAUDIA blocked unsupported-clmm-pda. No authenticated paired marks, CLMM effective depth, full ELF or empirical high leverage approval. HISTORY_CAPTURE_COMPLETE means collection completed, NOT coverage/price acceptance. Need raw saved public receipts and source/IDL artifacts for analysis, no secrets. Prior live source approval, dual runtime integration, production deployment authorization and real multi-market smoke pending. 
