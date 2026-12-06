#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 0 || ( $# -eq 1 && ( "${1:-}" == --renew || "${1:-}" == --review || "${1:-}" == --replace-stopped || "${1:-}" == --single-market || "${1:-}" == --governance-plan || "${1:-}" == --governance-single-market || "${1:-}" == --after-governance || "${1:-}" == --resume-claudia ) ) ]]
test "${CODESPACES:-}" = true
[[ "${CODESPACE_NAME:-}" =~ ^[a-z0-9-]+$ ]]
test "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" = app.github.dev
test -z "${VERCEL:-}"
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
CUSTODY="$HOME/.dardo-custody"
RELEASE="$CUSTODY/hybrid-multivenue-release-v1"
ROOT="$RELEASE/runtime-v4"
for d in "$CUSTODY/hybrid-candidate-stage-v1" "$CUSTODY/hybrid-keeper-runtime-v1" "$CUSTODY/hybrid-owner-runtime-v1" "$RELEASE" "$ROOT"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
exec 9< "$CUSTODY/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$CUSTODY/hybrid-keeper-runtime-v1"; flock -n 8
exec 6< "$CUSTODY/hybrid-owner-runtime-v1"; flock -n 6
exec 7< "$RELEASE"; flock -n 7
exec 5< "$ROOT"; flock -n 5
export DARDO_V4_CODESPACE_LOCKS=1
unset DARDO_V4_FINITE_PILOT DARDO_UPGRADE_RPC DARDO_HYBRID_PILOT_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXECUTION_MINTS DARDO_DEVNET_TCG_PILOT DARDO_DEVNET_100X_PILOT DARDO_EXPLICIT_PROFIT_REVIEW DARDO_LOCAL_READS
export DARDO_PRIVATE_RPC=1 DARDO_PRIVATE_HYBRID=1 DARDO_HYBRID_ONLY=1 DARDO_HYBRID_EXECUTION=1
export DARDO_HYBRID_ORIGIN="https://${CODESPACE_NAME}-3000.app.github.dev"
export DARDO_HYBRID_MULTIVENUE_HEALTH="$ROOT" DARDO_HYBRID_MANIFEST="$ROOT/manifest.json" DARDO_HYBRID_IDL="$ROOT/adaptive_perps.json"
export DARDO_HYBRID_EXECUTION_APPROVAL="$ROOT/owner-approval.json" DARDO_HYBRID_OWNER_JOURNAL="$ROOT/owner.sqlite"
export DARDO_MARKET_DATA_PORT=3180 DARDO_SOURCE_PINS="$PWD/services/market-data/census-observed-pins.json" DARDO_PARTIAL_RECEIPT_CHART=1
if [[ "${1:-}" == --governance-plan ]]; then
 export DARDO_V4_RPC_PACING=1
 node --experimental-strip-types scripts/hybrid-v4-codespace-governance.mjs --plan
 exit 0
elif [[ "${1:-}" == --governance-single-market || "${1:-}" == --after-governance ]]; then
 export DARDO_V4_RPC_PACING=1 DARDO_V4_FINITE_PILOT=1
 if [[ "${1:-}" == --governance-single-market ]]; then
  node --experimental-strip-types scripts/hybrid-v4-codespace-governance.mjs --renew
 fi
 node --experimental-strip-types services/hybrid/multivenue-operational-renew.mjs --after-governance
elif [[ "${1:-}" == --resume-claudia ]]; then
 export DARDO_V4_RPC_PACING=1 DARDO_V4_FINITE_PILOT=1
 node --experimental-strip-types services/hybrid/multivenue-operational-renew.mjs --resume-claudia
elif [[ "${1:-}" == --review ]]; then
 unset DARDO_HYBRID_EXECUTION DARDO_HYBRID_EXECUTION_APPROVAL DARDO_HYBRID_OWNER_JOURNAL
elif [[ "${1:-}" == --renew || "${1:-}" == --replace-stopped || "${1:-}" == --single-market ]]; then
 export DARDO_V4_RPC_PACING=1
 if [[ "${1:-}" == --single-market ]]; then
  export DARDO_V4_FINITE_PILOT=1
  node --experimental-strip-types services/hybrid/multivenue-operational-renew.mjs --single-market
 elif [[ "${1:-}" == --replace-stopped ]]; then
  node --experimental-strip-types services/hybrid/multivenue-operational-renew.mjs --replace-stopped
 else
  node --experimental-strip-types services/hybrid/multivenue-operational-renew.mjs
 fi
else
 export DARDO_V4_RPC_PACING=1
 node --experimental-strip-types services/hybrid/multivenue-operational-prepare.mjs
fi
# Services share the governor. A chart/frontend failure must not stop the
# protective workers during an active execution lease. No restart loops.
worker="" web="" data=""
cleanup(){ trap - EXIT INT TERM; for p in "$worker" "$web" "$data"; do if [[ -n "$p" ]]; then kill -TERM -- "-$p" 2>/dev/null || true; fi; done; for p in "$worker" "$web" "$data"; do if [[ -n "$p" ]]; then wait "$p" 2>/dev/null || true; fi; done; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ "${1:-}" == --resume-claudia ]]; then
 # Cache-only auxiliary server: no chart/catalog upstream requests during this scoped test.
 export DARDO_V4_PILOT_CACHE_ONLY=1
fi
setsid bash scripts/hybrid-multivenue-market-data.sh & data=$!
if [[ "${1:-}" != --review ]]; then
 setsid node --experimental-strip-types services/hybrid/multivenue-workers-devnet.mjs --run-prepared & worker=$!
fi
setsid corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3000 & web=$!
printf 'DARDO_V4_PRIVATE_TERMINAL origin=%s\n' "$DARDO_HYBRID_ORIGIN"
if [[ -n "$worker" ]]; then wait "$worker"; else wait -n "$web" "$data"; fi
