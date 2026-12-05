#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
node --test tests/market-data/high-leverage-plan.test.mjs tests/market-data/risk-envelope.test.mjs tests/market-data/independent-candidates.test.mjs
node services/market-data/high-leverage-review.mjs
source scripts/gate6f-pilot-env.sh
node services/market-data/independent-candidates-cli.mjs
