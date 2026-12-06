#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  --verify)
    node --experimental-strip-types --test tests/hybrid/multivenue-workers.test.mjs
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
