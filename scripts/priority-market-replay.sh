#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source scripts/gate6f-pilot-env.sh
node --test tests/market-data/engine.test.mjs tests/live/meteora-observation.test.mjs
node services/market-data/priority-virtual-review.mjs
node services/market-data/stonk-dlmm-review.mjs
