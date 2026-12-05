#!/usr/bin/env bash
# New browser client checks and corrected read-only capital quote.
# Do not repeat already accepted H5.2a LiteSVM regression.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
node --check apps/web/app/r07/hybrid-review-client.mjs
node --test tests/hybrid/owner-execution-client.test.mjs
pnpm --filter @adaptive-perps/web typecheck
echo HYBRID_H52B_EXECUTION_CLIENT_LOCAL_PASS
if [[ "${1:-}" == "--capital" ]]; then
  export NODE_USE_ENV_PROXY=1
  export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
  test -f "$DARDO_HELIUS_BUDGET_DB"
  : "${HELIUS_API_KEY:?Existing Helius configuration required}"
  node --experimental-strip-types services/deploy/hybrid-capital-options.mjs
fi
