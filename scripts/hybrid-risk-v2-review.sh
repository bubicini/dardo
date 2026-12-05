#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
test -d node_modules
OUT="$PWD/.dardo-data/hybrid-risk-v2-lifecycle"
printf '%s  %s\n' af030397765ebdd0947cab508d920742ac53864267abf1f85266842b03a4f5c3 "$OUT/adaptive_perps.so" 4ccb95c087508c7a4b3ec8ba15ba248c3ba28e4994f141d2ff2d4af37ff2f176 "$OUT/adaptive_perps.json" | sha256sum -c -
node --experimental-strip-types --test tests/hybrid/risk-v2-review.test.mjs
echo DARDO_RISK_V2_REVIEW_LOCAL_PASS
