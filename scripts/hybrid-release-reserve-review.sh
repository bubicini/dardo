#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
node --test tests/hybrid/release-reserve-coherence.test.mjs
[[ $# -eq 1 && "$1" == --sample ]]
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB=/workspaces/dardo-gate5e/.dardo-data/helius.sqlite
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
mkdir -p .dardo-data
exec 9> .dardo-data/release-reserve-evidence.lock
flock -n 9
node --experimental-strip-types services/market-data/release-reserve-evidence.mjs --sample
echo DARDO_RELEASE_RESERVE_REVIEW_COMPLETE
