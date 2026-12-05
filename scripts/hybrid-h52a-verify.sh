#!/usr/bin/env bash
# H5.2a: actual owner signed transaction in LiteSVM, private host only;
# optional read-only capital options. No live submission, rebuild or restart.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/owner-submission.mjs
node --check services/hybrid/private-http.mjs
node --check services/deploy/hybrid-capital-options.mjs
node --test tests/hybrid/private-wallet-auth.test.mjs
bash scripts/hybrid-h44a-verify.sh
echo HYBRID_H52A_OWNER_SUBMISSION_LOCAL_PASS
if [[ "${1:-}" == "--capital" ]]; then
  export NODE_USE_ENV_PROXY=1
  export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
  test -f "$DARDO_HELIUS_BUDGET_DB"
  : "${HELIUS_API_KEY:?Existing Helius configuration required}"
  node --experimental-strip-types services/deploy/hybrid-capital-options.mjs
fi
