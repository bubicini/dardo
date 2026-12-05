#!/usr/bin/env bash
# H5.3f3: separately authorized irreversible activation; never blind retry.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --activate-devnet) MODE=activate; test -t 0 ;;
 --reconcile) MODE=reconcile ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY
RUN="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
test -d "$RUN" && test ! -L "$RUN"
test "$(stat -c '%a:%u' "$RUN")" = "700:$(id -u)"
exec 9< "$RUN"
flock -n 9
node --check services/deploy/hybrid-activation-execute.mjs
node --check services/hybrid/activation-oracle-prefix.mjs
if [[ "$MODE" == activate ]]; then node --test --test-name-pattern="recovery journal cumulative limit" tests/hybrid/activation-oracle-prefix.test.mjs; fi
node --experimental-strip-types services/deploy/hybrid-activation-execute.mjs "$MODE"
