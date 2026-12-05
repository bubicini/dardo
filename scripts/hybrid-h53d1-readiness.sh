#!/usr/bin/env bash
# H5.3d1: post-marker exit regression plus read-only bootstrap simulation.
# No real signing, send, initialization, migration or service restart.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
bash scripts/hybrid-h43a-verify.sh
echo HYBRID_H53D1_POST_MARKER_EXIT_LOCAL_PASS
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
export DARDO_EXPECTED_INVENTORY=c31432af829eaf8a1397190b08da0a9f48055cc5e77b74c776336ff915aead7e
export DARDO_FINALIZED_UPGRADE_SLOT=529699715
node --check services/deploy/hybrid-bootstrap-readiness.mjs
node services/deploy/hybrid-candidate-preflight.mjs .dardo-data/wallet-first-pilot/adaptive_perps.so .dardo-data/hybrid-h31-nonfixture/adaptive_perps.so installed GLGgys6swGc72Qa6cBbn3y774CRzCDiDRUrjXPvjyqtL
node --experimental-strip-types services/deploy/hybrid-bootstrap-readiness.mjs
echo HYBRID_H53D1_ACTIVATION_READINESS_COMPLETE
