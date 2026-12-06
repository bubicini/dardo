#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 1 && "$1" == --sample ]]
node --experimental-strip-types --test tests/hybrid/release-source-batch.test.mjs
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB=/workspaces/dardo-gate5e/.dardo-data/helius.sqlite
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
mkdir -p .dardo-data
exec 9> .dardo-data/release-source-batch.lock
flock -n 9
node --experimental-strip-types services/market-data/release-source-batch-review.mjs
echo DARDO_RELEASE_SOURCE_BATCH_COMPLETE
