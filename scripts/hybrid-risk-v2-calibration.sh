#!/usr/bin/env bash
# No service restart, signers, deployment, or build.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
ACTIVE=/workspaces/dardo-gate5e
test -d "$ACTIVE/node_modules"
if [[ ! -e node_modules && ! -L node_modules ]]; then ln -s "$ACTIVE/node_modules" node_modules; fi
test -d node_modules
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="$ACTIVE/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
node --test tests/hybrid/risk-v2-stress.test.mjs
node --experimental-strip-types services/hybrid/risk-v2-calibration.mjs "$ACTIVE/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"
