#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --experimental-strip-types --test tests/hybrid/release-source-math.test.mjs tests/hybrid/release-source-dlmm.test.mjs
echo DARDO_RELEASE_SOURCE_LOCAL_PASS
node --experimental-strip-types services/market-data/release-source-candidate-review.mjs
echo DARDO_RELEASE_SOURCE_REPLAY_COMPLETE
