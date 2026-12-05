#!/usr/bin/env bash
# Reuse the exact accepted H3.1 artifacts; no compiler, RPC or signing keys.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
OUT="$PWD/.dardo-data/hybrid-h31-fixture"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' bb495b21c2d9c5de2a9b2b8b10a9be2b9d8788dc77a8865fe56fe6b7ac007364 "$DARDO_HYBRID_ELF" 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348 "$DARDO_HYBRID_IDL" | sha256sum -c -
pnpm --filter @adaptive-perps/sdk typecheck
node --experimental-strip-types --test tests/integration/hybrid-sdk.test.cjs
echo HYBRID_H40_SDK_LOCAL_PASS
