#!/usr/bin/env bash
# Only changed-path checks; existing raw evidence reused without RPC.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source scripts/gate6g-pilot-env.sh
node --check services/deploy/gate6g-tcg.mjs
node --check services/market-data/worker.mjs
node --experimental-strip-types --test tests/fixtures/profit-review.test.mjs tests/market-data/engine.test.mjs
pnpm --filter @adaptive-perps/web typecheck
node services/market-data/gate6g-replay-evidence.mjs
echo GATE6G_TCG_READY_FOR_PREPARE
node services/deploy/gate6g-tcg.mjs prepare
