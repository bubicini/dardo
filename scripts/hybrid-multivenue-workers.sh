#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  --verify)
    node --experimental-strip-types --test tests/hybrid/multivenue-workers.test.mjs
    OUT="$PWD/.dardo-data/hybrid-multivenue"
    export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
    printf '%s  %s\n' dcba47ae3debd45d8506071cf572b905ff1266ce50eaebffb9c7c86b4bfd27ee "$DARDO_HYBRID_ELF" c4eef8fad5f5eeff97ffad85c111740fde70f22740d607ba689a465949530a1d "$DARDO_HYBRID_IDL" | sha256sum -c -
    node --experimental-strip-types --test tests/integration/hybrid-multivenue-oracle.test.cjs
    echo DARDO_MULTIVENUE_WORKERS_LOCAL_PASS
    ;;
  --init-journals|--run)
    [[ $# -eq 1 ]]
    : "${DARDO_HYBRID_MULTIVENUE_HEALTH:?Explicit private release directory required}"
    export NODE_USE_ENV_PROXY=1
    : "${DARDO_HELIUS_BUDGET_DB:?Existing shared budget required}"
    : "${HELIUS_API_KEY:?Existing Helius configuration required}"
    exec 9> "$DARDO_HYBRID_MULTIVENUE_HEALTH/workers.lock"
    flock -n 9
    node --experimental-strip-types services/hybrid/multivenue-workers-devnet.mjs "$1"
    ;;
  *) exit 2;;
esac
