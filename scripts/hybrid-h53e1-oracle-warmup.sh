#!/usr/bin/env bash
# H5.3e1: foreground bounded oracle warmup; no hybrid activation.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --warmup-devnet) MODE=warmup; test -t 0 ;;
 --resume-devnet) MODE=resume; test -t 0 ;;
 --transition-devnet) MODE=transition; test -t 0 ;;
 --extend-transition-devnet) MODE=extend; test -t 0 ;;
 --activation-window-devnet) MODE=activation-window; test -t 0 ;;
 --recovery-window-devnet) MODE=recovery-window; test -t 0 ;;
 --pilot-window-devnet) MODE=pilot-window; test -t 0 ;;
 --reconcile) MODE=reconcile ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE
CUSTODY="$HOME/.dardo-custody"
RUN="$CUSTODY/hybrid-candidate-stage-v1"
for dir in "$CUSTODY" "$RUN"; do
 test -d "$dir" && test ! -L "$dir"
 test "$(stat -c '%a:%u' "$dir")" = "700:$(id -u)"
done
# Distinct oracle lock; only one operator/publisher on this host.
exec 9< "$RUN"
flock -n 9
node --check services/hybrid/oracle-warmup.mjs
node --test tests/hybrid/oracle-fee.test.mjs
if [[ "$MODE" == extend || "$MODE" == activation-window || "$MODE" == recovery-window || "$MODE" == pilot-window ]]; then
 : # Previously accepted transition suite; new fee tests above.
elif [[ "$MODE" == transition ]]; then
 node --check services/hybrid/oracle-transition.mjs
 node --test tests/hybrid/oracle-transition.test.mjs
else
 node --test tests/hybrid/oracle-clock.test.mjs tests/hybrid/oracle-receipt.test.mjs tests/hybrid/oracle-expiry.test.mjs tests/hybrid/oracle-transient.test.mjs
fi
node --experimental-strip-types services/hybrid/oracle-warmup.mjs "$MODE"
