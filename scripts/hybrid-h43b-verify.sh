#!/usr/bin/env bash
# H4.3b: scoped inventory and R07 lifecycle regression, no external RPC.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check apps/web/app/r07/hybrid-review-client.mjs
node --check services/hybrid/private-http.mjs
pnpm --filter @adaptive-perps/web typecheck
bash scripts/hybrid-h43a-verify.sh
bash scripts/hybrid-h42e-verify.sh
echo HYBRID_H43B_R07_OWNER_LIFECYCLE_LOCAL_PASS
