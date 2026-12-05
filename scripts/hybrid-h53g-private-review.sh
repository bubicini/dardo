#!/usr/bin/env bash
# H5.3g: stopped-pilot reconciliation and private review-only frontend.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
test -z "$(git status --porcelain)"
test "${CODESPACES:-}" = true
[[ "${CODESPACE_NAME:-}" =~ ^[a-z0-9-]+$ ]]
test "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" = app.github.dev
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_HYBRID_EXECUTION DARDO_HYBRID_PILOT_EXECUTION DARDO_HYBRID_EXECUTION_APPROVAL DARDO_HYBRID_OWNER_JOURNAL DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXECUTION_MINTS DARDO_DEVNET_TCG_PILOT DARDO_DEVNET_100X_PILOT DARDO_EXPLICIT_PROFIT_REVIEW DARDO_LOCAL_READS
export DARDO_PRIVATE_RPC=1 DARDO_PRIVATE_HYBRID=1 DARDO_HYBRID_ONLY=1
export DARDO_MARKET_DATA_PORT=3180
export DARDO_SOURCE_PINS="$PWD/services/market-data/census-observed-pins.json"
export DARDO_PARTIAL_RECEIPT_CHART=1
export DARDO_HYBRID_ORIGIN="https://${CODESPACE_NAME}-3000.app.github.dev"
RUN="$HOME/.dardo-custody/hybrid-candidate-stage-v1"
KEEPER="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
for d in "$RUN" "$KEEPER"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
export DARDO_HYBRID_MANIFEST="$KEEPER/manifest.json"
export DARDO_HYBRID_IDL="$PWD/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"
case "$1" in
 --prepare)
  exec 9< "$RUN"; flock -n 9
  exec 8< "$KEEPER"; flock -n 8
  node --check services/deploy/hybrid-flat-pilot-readiness.mjs
  node --experimental-strip-types services/hybrid/oracle-warmup.mjs reconcile
  node --experimental-strip-types services/deploy/hybrid-flat-pilot-readiness.mjs
  ;;
 --market-data)
  export DARDO_PARTIAL_HISTORY=1
  unset DARDO_MARKET_STREAM DARDO_NATIVE_CATALOG DARDO_CATALOG_MINTS DARDO_ARCHIVAL_LOOKUP
  test -f "$DARDO_SOURCE_PINS"
  # Separate read-only market-worker lock; never hold the oracle or keeper lock.
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  exec corepack pnpm market:serve
  ;;
 --repair-history)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  node --experimental-strip-types --test --test-name-pattern="historical observed double-flag buy" tests/market-data/engine.test.mjs
  node --check services/market-data/replay-h53h-arguments.mjs
  node --experimental-strip-types services/market-data/replay-h53h-arguments.mjs
  ;;
 --repair-amount)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  node --experimental-strip-types --test --test-name-pattern="historical two-hop buy reconciles pool-paid buyback" tests/market-data/engine.test.mjs
  node --check services/market-data/replay-h53h-arguments.mjs
  node --experimental-strip-types services/market-data/replay-h53h-arguments.mjs amount
  ;;
 --repair-amount-batch)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  node --experimental-strip-types --test --test-name-pattern="historical real retained budget and nested Pump sell" tests/market-data/engine.test.mjs
  node --experimental-strip-types --test --test-name-pattern="revoked mint equal anchors extend" tests/market-data/historical-usd.test.mjs
  node --experimental-strip-types services/market-data/replay-h53h-arguments.mjs amount-batch
  ;;
 --diagnose-amount-batch)
  node --check services/market-data/diagnose-h53h-exclusions.mjs
  node --experimental-strip-types services/market-data/diagnose-h53h-exclusions.mjs amount-batch
  ;;
 --diagnose-amount-resume)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  # FX fairness regression was accepted on bbbe158; only check changed CLI.
  node --check services/market-data/diagnose-h53h-exclusions.mjs
  node --experimental-strip-types services/market-data/diagnose-h53h-exclusions.mjs amount
  ;;
 --diagnose-amount)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  node --experimental-strip-types --test --test-name-pattern="historical FX head and backward pages alternate" tests/market-data/historical-usd.test.mjs
  node --check services/market-data/diagnose-h53h-exclusions.mjs
  node --experimental-strip-types services/market-data/diagnose-h53h-exclusions.mjs amount
  ;;
 --diagnose-history)
  test ! -L "$KEEPER/review-market-worker.lock"
  exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
  node --check services/market-data/diagnose-h53h-exclusions.mjs
  node --experimental-strip-types services/market-data/diagnose-h53h-exclusions.mjs
  ;;
 --validate-history)
  node --experimental-strip-types --test tests/market-data/historical-usd.test.mjs
  node --experimental-strip-types --test --test-name-pattern="historical 2025 layouts|historical native multi-hop" tests/market-data/engine.test.mjs
  corepack pnpm --filter @adaptive-perps/web typecheck
  echo H53H_NATIVE_HISTORY_VALIDATION_PASS
  ;;
 --pilot-prepare|--pilot-prepare-resume|--pilot-prepare-accepted)
  test -t 0
  exec 9< "$RUN"; flock -n 9
  exec 8< "$KEEPER"; flock -n 8
  test ! -e "$HOME/.dardo-custody/hybrid-owner-runtime-v1" && test ! -L "$HOME/.dardo-custody/hybrid-owner-runtime-v1"
  if [[ "$1" == --pilot-prepare ]]; then
    node --test tests/hybrid/pilot-health.test.mjs
    node --test --test-name-pattern="pilot journal cumulative limit" tests/hybrid/activation-oracle-prefix.test.mjs
  fi
  if [[ "$1" == --pilot-prepare ]]; then node --test tests/hybrid/native-data-boundary.test.mjs; fi
  if [[ "$1" == --pilot-prepare ]]; then node --experimental-strip-types --test tests/market-data/native-usd-audit.test.mjs; fi
  if [[ "$1" != --pilot-prepare-accepted ]]; then
    node --experimental-strip-types --test tests/market-data/historical-usd.test.mjs
    node --experimental-strip-types --test --test-name-pattern="historical 2025 layouts|historical native multi-hop" tests/market-data/engine.test.mjs
    corepack pnpm --filter @adaptive-perps/web typecheck
  else
    # Owner verified all prior validation and exact five-receipt repair at 0c50b06.
    # Keep the existing funding, custody, state and journal checks unchanged.
    git merge-base --is-ancestor 0c50b06b3fdf3666e15a1cbc811a0169187ea587 HEAD
    echo H53H_ACCEPTED_HISTORY_VALIDATION_REUSED
  fi
  node --check services/deploy/hybrid-pilot-prepare.mjs
  node --check services/deploy/hybrid-pilot-owner-prepare.mjs
  node --experimental-strip-types services/deploy/hybrid-pilot-prepare.mjs prepare
  node --experimental-strip-types services/deploy/hybrid-pilot-owner-prepare.mjs
  ;;
 --review-web|--pilot-web)
  test -t 0
  test "$(sha256sum "$DARDO_HYBRID_MANIFEST" | cut -d' ' -f1)" = 38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c
  test "$(sha256sum "$DARDO_HYBRID_IDL" | cut -d' ' -f1)" = 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348
  # Keep the accepted generated IDL untouched. The Next private loader requires
  # a non-group/world-writable, operator-owned artifact; stage a private copy.
  REVIEW_IDL="$KEEPER/review-idl.json"
  if [[ ! -e "$REVIEW_IDL" && ! -L "$REVIEW_IDL" ]]; then
    (set -o noclobber; cat "$DARDO_HYBRID_IDL" > "$REVIEW_IDL")
  fi
  test -f "$REVIEW_IDL" && test ! -L "$REVIEW_IDL"
  test "$(stat -c '%a:%u' "$REVIEW_IDL")" = "600:$(id -u)"
  test "$(sha256sum "$REVIEW_IDL" | cut -d' ' -f1)" = 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348
  export DARDO_HYBRID_IDL="$REVIEW_IDL"
  test -z "${VERCEL:-}" || { echo H53G_PRIVATE_CONFIG_BLOCKED:vercel_environment >&2; exit 1; }
  NODE_USE_ENV_PROXY=1 node scripts/cache-troll-token-image.mjs
  node --test tests/hybrid/auto-terms.test.mjs
  corepack pnpm --filter @adaptive-perps/web typecheck
  printf 'Verify Codespaces Ports: port 3000 visibility PRIVATE, then type PRIVATE_PORT_3000: '
  read -r consent; test "$consent" = PRIVATE_PORT_3000
  if [[ "$1" == --pilot-web ]]; then
    OWNER="$HOME/.dardo-custody/hybrid-owner-runtime-v1"
    test -d "$OWNER" && test ! -L "$OWNER"
    test "$(stat -c '%a:%u' "$OWNER")" = "700:$(id -u)"
    exec 6< "$OWNER"; flock -n 6
    export DARDO_HYBRID_EXECUTION=1 DARDO_HYBRID_PILOT_EXECUTION=1
    export DARDO_HYBRID_EXECUTION_APPROVAL="$OWNER/approval.json" DARDO_HYBRID_OWNER_JOURNAL="$OWNER/owner.sqlite"
    test -f "$DARDO_HYBRID_EXECUTION_APPROVAL" && test -f "$DARDO_HYBRID_OWNER_JOURNAL"
    printf 'Enable bounded private Devnet submission (no transaction now). Type ENABLE_DEVNET_OWNER_PILOT_12: '
    read -r consent; test "$consent" = ENABLE_DEVNET_OWNER_PILOT_12
    printf 'H53H_PRIVATE_PILOT_WEB origin=%s execution=bounded\n' "$DARDO_HYBRID_ORIGIN"
  else
    printf 'H53G_PRIVATE_REVIEW_WEB origin=%s execution=disabled\n' "$DARDO_HYBRID_ORIGIN"
  fi
  exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3000
  ;;
 *) exit 2 ;;
esac
