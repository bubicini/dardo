#!/usr/bin/env bash
# Owner-only private Devnet QA startup. Only explicit fund mode signs a bounded top-up.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
source scripts/wallet-first-browse-env.sh
export DARDO_RPC_METRICS=1
case "${1:-}" in
  check)
    node services/live/wallet-first-runtime-check.mjs prestart
    ;;
  fund)
    CUSTODY="$HOME/.dardo-custody"
    test -d "$CUSTODY" && test ! -L "$CUSTODY"
    test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
    exec 9< "$CUSTODY"
    flock -n 9
    node services/live/wallet-first-runtime-check.mjs fund
    ;;
  keeper)
    node services/live/wallet-first-runtime-check.mjs prestart
    exec corepack pnpm live:keeper "$DARDO_TROLL_MINT"
    ;;
  relay)
    node services/live/wallet-first-runtime-check.mjs prestart
    exec corepack pnpm live:relay "$DARDO_TROLL_MINT" "$DARDO_TROLL_MIGRATION"
    ;;
  market)
    # Observation only: no new market registration or execution.
    exec corepack pnpm market:serve
    ;;
  web)
    # Candidate ABI stays off until an exact finalized deployment and healthy
    # live state have been verified; this process is for initial flat QA only.
    export DARDO_WALLET_CLOSE_CANDIDATE=1
    node services/live/wallet-first-runtime-check.mjs ready
    exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3000
    ;;
  *) echo "Use check, fund, keeper, relay, market or web"; exit 2 ;;
esac
