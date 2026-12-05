#!/usr/bin/env bash
# H5.3d2: inactive Devnet bootstrap only, or reconcile an existing intent.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --bootstrap-devnet) MODE=bootstrap; test -t 0 ;;
 --reconcile) MODE=reconcile ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY DARDO_FINALIZED_UPGRADE_SLOT
CUSTODY="$HOME/.dardo-custody"
test -d "$CUSTODY" && test ! -L "$CUSTODY"
test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
exec 9< "$CUSTODY"
flock -n 9
node --check services/deploy/hybrid-candidate-preflight.mjs
node --check services/deploy/hybrid-bootstrap-execute.mjs
node --experimental-strip-types services/deploy/hybrid-bootstrap-execute.mjs "$MODE"
