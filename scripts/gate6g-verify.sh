#!/usr/bin/env bash
# Focused release acceptance. Read-only provider evidence, no chain writes.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
source scripts/gate6f-pilot-env.sh
node --experimental-strip-types --test tests/fixtures/owner-read-retry.test.mjs tests/fixtures/pilot-chart-reserve.test.mjs tests/fixtures/profit-review.test.mjs tests/market-data/engine.test.mjs
pnpm --filter @adaptive-perps/web typecheck
node --check services/market-data/gate6g-evidence.mjs
node services/market-data/gate6g-evidence.mjs
echo GATE6G_FOCUSED_CHECKS_COMPLETE
