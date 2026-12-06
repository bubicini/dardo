#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 1 && "$1" == --activate ]]
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
ROOT="$HOME/.dardo-custody/hybrid-multivenue-release-v1"
for d in "$ROOT" "$ROOT/runtime-v4"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
exec 7< "$ROOT/runtime-v4"; flock -n 7
exec node --experimental-strip-types services/deploy/multivenue-activate-markets.mjs "$1"
