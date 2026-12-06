#!/usr/bin/env bash
# Optional read-only catalog/chart worker for the private V4 pilot.
# No signer, execution lease mutation, deployment or chain write.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ ( $# -eq 0 || ( $# -eq 1 && "${1:-}" == --native-refresh ) ) && "${CODESPACES:-}" == true ]]
test -z "${VERCEL:-}"
export NODE_USE_ENV_PROXY=1 DARDO_PRIVATE_RPC=1 DARDO_PARTIAL_RECEIPT_CHART=1 DARDO_V4_READONLY_DATA=1
export DARDO_HELIUS_BUDGET_DB="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
export DARDO_MARKET_DATA_PORT=3180 DARDO_SOURCE_PINS="$PWD/services/market-data/census-observed-pins.json"
test -f "$DARDO_HELIUS_BUDGET_DB" && test -f "$DARDO_SOURCE_PINS"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_HYBRID_EXECUTION DARDO_HYBRID_EXECUTION_APPROVAL DARDO_HYBRID_OWNER_JOURNAL DARDO_HYBRID_PILOT_EXECUTION DARDO_EXECUTION_MINTS DARDO_MARKET_STREAM DARDO_NATIVE_CATALOG DARDO_ARCHIVAL_LOOKUP DARDO_PARTIAL_HISTORY
CUSTODY="$HOME/.dardo-custody"
KEEPER="$CUSTODY/hybrid-keeper-runtime-v1"
ROOT="$CUSTODY/hybrid-multivenue-release-v1/runtime-v4"
for d in "$KEEPER" "$ROOT"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
if [[ "${1:-}" == --native-refresh ]]; then
 # Acquire the same custody fences as the private terminal. Never run
 # historical maintenance against an active oracle/trading session.
 for d in "$CUSTODY/hybrid-candidate-stage-v1" "$CUSTODY/hybrid-owner-runtime-v1" "$CUSTODY/hybrid-multivenue-release-v1"; do
  test -d "$d" && test ! -L "$d"
  test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
 done
 exec 9< "$CUSTODY/hybrid-candidate-stage-v1"; flock -n 9
 exec 8< "$KEEPER"; flock -n 8
 exec 6< "$CUSTODY/hybrid-owner-runtime-v1"; flock -n 6
 exec 4< "$CUSTODY/hybrid-multivenue-release-v1"; flock -n 4
 exec 5< "$ROOT"; flock -n 5
 unset DARDO_V4_FINITE_PILOT DARDO_V4_PILOT_CACHE_ONLY DARDO_V4_RPC_PACING
 export DARDO_NATIVE_REFRESH_LOCKED=1
fi
manifest="$ROOT/manifest.json"
test -f "$manifest" && test ! -L "$manifest"
test "$(stat -c '%a:%u' "$manifest")" = "600:$(id -u)"
# Resolve catalog hints by exact approved manifest; never use them as execution permissions.
DARDO_CATALOG_MINTS="$(node --experimental-strip-types --input-type=module -e '
import {readFileSync} from "node:fs";
import {parseHybridMultivenueManifest} from "./services/hybrid/manifest.mjs";
const m=parseHybridMultivenueManifest(JSON.parse(readFileSync(process.argv[1],"utf8")));
if(m.markets.length!==3) throw Error("Unexpected pilot scope");
console.log(m.markets.map(x=>x.mint.toBase58()).join(","));
' "$manifest")"
export DARDO_CATALOG_MINTS
# Reuse legacy market-worker lock so only one catalog writer can run.
test ! -L "$KEEPER/review-market-worker.lock"
exec 7>"$KEEPER/review-market-worker.lock"; flock -n 7
if [[ "${1:-}" == --native-refresh ]]; then
 exec node --experimental-strip-types services/market-data/worker.mjs native-refresh
fi
printf 'DARDO_V4_READONLY_MARKET_DATA port=3180\n'
exec corepack pnpm market:serve
