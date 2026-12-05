#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
test -d node_modules
OUT="$PWD/.dardo-data/hybrid-risk-v2-lifecycle"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' af030397765ebdd0947cab508d920742ac53864267abf1f85266842b03a4f5c3 "$DARDO_HYBRID_ELF" 4ccb95c087508c7a4b3ec8ba15ba248c3ba28e4994f141d2ff2d4af37ff2f176 "$DARDO_HYBRID_IDL" | sha256sum -c -
node --experimental-strip-types --test tests/integration/hybrid-risk-v2-packets.test.cjs
echo DARDO_RISK_V2_PACKET_SVM_PASS
