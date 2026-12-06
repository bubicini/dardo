#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 1 ]]
case "$1" in --warmup|--resume-warmup) ;; *) exit 2;; esac
ACTIVE=/workspaces/dardo-gate5e
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="$ACTIVE/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
ROOT="$HOME/.dardo-custody"
for d in hybrid-candidate-stage-v1 hybrid-keeper-runtime-v1 hybrid-owner-runtime-v1 hybrid-multivenue-release-v1; do
 test -d "$ROOT/$d" && test ! -L "$ROOT/$d"
 test "$(stat -c '%a:%u' "$ROOT/$d")" = "700:$(id -u)"
done
exec 9< "$ROOT/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$ROOT/hybrid-keeper-runtime-v1"; flock -n 8
exec 6< "$ROOT/hybrid-owner-runtime-v1"; flock -n 6
exec 7< "$ROOT/hybrid-multivenue-release-v1"; flock -n 7
exec node --experimental-strip-types services/hybrid/multivenue-warmup-devnet.mjs "$1"
