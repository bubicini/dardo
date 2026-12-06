#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
ACTIVE=/workspaces/dardo-gate5e
node --test tests/hybrid/release-coherence.test.mjs
node services/market-data/release-coherence-review.mjs "$ACTIVE/.dardo-data/gate6g-partial-477469907.sqlite"
if [[ $# -eq 0 ]]; then
 echo 'DARDO_RELEASE_LOCAL_EVIDENCE_PASS (no RPC; use --discover for bounded native discovery)'
 exit 0
fi
[[ $# -eq 1 && "$1" == --discover ]]
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="$ACTIVE/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
mkdir -p .dardo-data
exec 9> .dardo-data/release-native-discovery.lock
flock -n 9
node --experimental-strip-types services/market-data/release-native-discovery.mjs --discover
node services/market-data/release-catalog-review.mjs .dardo-data/release-native-477469907.sqlite --strict-native
node services/market-data/release-coherence-review.mjs .dardo-data/release-native-477469907.sqlite
echo DARDO_RELEASE_NATIVE_REVIEW_COMPLETE
