#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 1 ]]
case "$1" in --fund-master|--reconcile-fund-master) ;; *) exit 2;; esac
ACTIVE=/workspaces/dardo-gate5e
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="$ACTIVE/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
ROOT="$HOME/.dardo-custody/hybrid-multivenue-release-v1"
RUNTIME="$ROOT/runtime-v4"
for d in "$ROOT" "$RUNTIME"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
# Warmup owns the outer release-directory lock; this separate governance lock
# excludes another capitalization/activation operation without interrupting price publication.
exec 7< "$RUNTIME"; flock -n 7
exec node --experimental-strip-types services/deploy/multivenue-fund-master.mjs "$1"
