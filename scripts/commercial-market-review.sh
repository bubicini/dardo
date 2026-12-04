#!/usr/bin/env bash
# Commercial selection first; only passed Pump candidates enter native review.
# Stonk is reported separately; it must never enter the PumpSwap proof path.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export NODE_USE_ENV_PROXY=1
node --test tests/market-data/commercial-rank.test.mjs
OUT=$(mktemp "$PWD/.dardo-data/commercial-review.XXXXXXXX")
node services/market-data/commercial-shortlist.mjs | tee "$OUT"
REPORT=$(jq -er 'select(.kind=="COMMERCIAL_SHORTLIST_COMPLETE") | .directory + "/commercial.json"' "$OUT")
source scripts/gate6f-pilot-env.sh
node services/market-data/stonk-venue-review.mjs "$REPORT"
node services/market-data/product-shortlist.mjs "$REPORT"
echo COMMERCIAL_NATIVE_REVIEW_COMPLETE
