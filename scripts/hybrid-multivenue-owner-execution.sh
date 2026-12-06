#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
test -d node_modules
OUT="$PWD/.dardo-data/hybrid-multivenue"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' dcba47ae3debd45d8506071cf572b905ff1266ce50eaebffb9c7c86b4bfd27ee "$DARDO_HYBRID_ELF" c4eef8fad5f5eeff97ffad85c111740fde70f22740d607ba689a465949530a1d "$DARDO_HYBRID_IDL" | sha256sum -c -
node --experimental-strip-types --test tests/integration/hybrid-multivenue-owner-execution.test.cjs
echo DARDO_MULTIVENUE_OWNER_EXECUTION_SVM_PASS
