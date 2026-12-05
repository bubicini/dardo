#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
test -d node_modules
OUT="$PWD/.dardo-data/hybrid-release-scaling"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' 6a31c5c3b6abebfd69e2c29a0dfcbf0c824290dfc1fb56a47d2b3fe0ec00660d "$DARDO_HYBRID_ELF" ee950c20fad233166242808f48e6c4b172addab64b291d1b33211d433ab45230 "$DARDO_HYBRID_IDL" | sha256sum -c -
node --experimental-strip-types --test tests/integration/hybrid-release-absolute-reserve.test.cjs tests/hybrid/release-market-screen.test.mjs
echo DARDO_RELEASE_COMMERCIAL_LOCAL_PASS
node services/market-data/release-catalog-review.mjs /workspaces/dardo-gate5e/.dardo-data/gate6g-partial-477469907.sqlite
