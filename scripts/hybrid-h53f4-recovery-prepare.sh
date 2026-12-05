#!/usr/bin/env bash
# Explicit recovery: exact Devnet oracle transfer and in-place unused keeper renewal.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --prepare) MODE=prepare; test -t 0 ;;
 --reconcile-funding) MODE=reconcile ;;
 --renew-keeper) MODE=renew; test -t 0 ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE
RUN="$HOME/.dardo-custody/hybrid-candidate-stage-v1"
KEEPER="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
for d in "$RUN" "$KEEPER"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
exec 9< "$RUN"
flock -n 9
exec 8< "$KEEPER"
flock -n 8
node --check services/deploy/hybrid-recovery-prepare.mjs
node --check services/hybrid/keeper-execution.mjs
node --experimental-strip-types services/deploy/hybrid-recovery-prepare.mjs "$MODE"
