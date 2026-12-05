#!/usr/bin/env bash
# Reclaim only prior c7 recovery after exact replacement verification.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
  --reclaim-devnet) MODE=reclaim; test -t 0 ;;
  --reconcile) MODE=reconcile ;;
  *) exit 2 ;;
esac
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
CUSTODY="$HOME/.dardo-custody"
test -d "$CUSTODY" && test ! -L "$CUSTODY"
test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
exec 9< "$CUSTODY"
flock -n 9
node --check services/deploy/hybrid-recycle-recovery.mjs
node --experimental-strip-types services/deploy/hybrid-recycle-recovery.mjs "$MODE"
