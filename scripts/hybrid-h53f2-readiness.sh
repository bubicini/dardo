#!/usr/bin/env bash
# H5.3f2: unsigned read-only activation rehearsal, optional local keeper provisioning.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
case "$1" in
 --preflight) ;;
 --prepare) test -t 0 ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY
node --check services/deploy/hybrid-activation-readiness.mjs
node --check services/hybrid/keeper-provision.mjs
node --experimental-strip-types services/deploy/hybrid-activation-readiness.mjs
if [[ "$1" == --prepare ]]; then
 node --experimental-strip-types services/hybrid/keeper-provision.mjs
fi
