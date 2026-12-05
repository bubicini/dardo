#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
ACTIVE=/workspaces/dardo-gate5e
test -d node_modules
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="$ACTIVE/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
ROOT="$HOME/.dardo-custody"
for d in hybrid-candidate-stage-v1 hybrid-keeper-runtime-v1 hybrid-owner-runtime-v1; do
 test -d "$ROOT/$d" && test ! -L "$ROOT/$d"
 test "$(stat -c '%a:%u' "$ROOT/$d")" = "700:$(id -u)"
done
exec 9< "$ROOT/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$ROOT/hybrid-keeper-runtime-v1"; flock -n 8
exec 6< "$ROOT/hybrid-owner-runtime-v1"; flock -n 6
OLD="$ACTIVE/.dardo-data/hybrid-h31-nonfixture"
NEW="$PWD/.dardo-data/hybrid-risk-v2-lifecycle"
node --experimental-strip-types services/deploy/hybrid-risk-v2-transition-quote.mjs "$OLD/adaptive_perps.so" "$OLD/adaptive_perps.json" "$NEW/adaptive_perps.so" "$NEW/adaptive_perps.json"
