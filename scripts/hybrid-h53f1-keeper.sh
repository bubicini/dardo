#!/usr/bin/env bash
# H5.3f1: read-only preflight or separately approved keeper operation.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --preflight) MODE=preflight ;;
 --run-devnet) MODE=run ;;
 --reconcile) MODE=reconcile ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE
if [[ "$MODE" != preflight ]]; then
 RUN="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
 test -d "$RUN" && test ! -L "$RUN"
 test "$(stat -c '%a:%u' "$RUN")" = "700:$(id -u)"
 exec 9< "$RUN"
 flock -n 9
fi
node --check services/hybrid/keeper-devnet.mjs
node --check services/hybrid/keeper-devnet-transport.mjs
if [[ "$MODE" == preflight ]]; then
 node --test tests/hybrid/keeper-devnet-transport.test.mjs
fi
node --experimental-strip-types services/hybrid/keeper-devnet.mjs "$MODE"
