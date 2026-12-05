#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
test -d node_modules
OUT="$PWD/.dardo-data/hybrid-single-source"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' 808f63284e3211661c1553b917505913131685ec4a0cff68fcbe18ac8eba236c "$DARDO_HYBRID_ELF" c4eef8fad5f5eeff97ffad85c111740fde70f22740d607ba689a465949530a1d "$DARDO_HYBRID_IDL" | sha256sum -c -
node --experimental-strip-types --test tests/integration/hybrid-single-source-review.test.cjs
echo DARDO_SINGLE_SOURCE_REVIEW_SVM_PASS
