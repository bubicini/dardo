#!/usr/bin/env bash
# Read-only quote followed by optional exact obsolete V1 buffer recycle.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test -z "$(git status --porcelain)"
export NODE_USE_ENV_PROXY=1 DARDO_WALLET_FIRST_PREFLIGHT=1
unset DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY DARDO_UPGRADE_SIGNATURE DARDO_USED_BUFFER
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
export DARDO_UPGRADE_RPC="https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY"
CUSTODY="$HOME/.dardo-custody"
test -d "$CUSTODY" && test ! -L "$CUSTODY"
test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
test -t 0
exec 9< "$CUSTODY"
flock -n 9
OLD="$PWD/.dardo-data/gate6f-devnet-pilot/adaptive_perps.so"
NEW="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
node --check services/deploy/wallet-first-recycle.mjs
RUN=$(mktemp -d "$CUSTODY/wallet-first-capital.XXXXXXXX")
node services/deploy/gate6f-preflight.mjs "$OLD" "$NEW" previous > "$RUN/before.json"
export DARDO_EXPECTED_INVENTORY
DARDO_EXPECTED_INVENTORY=$(jq -er '.inventory.digest' "$RUN/before.json")
jq '{current,inventory,payerLamports,rent,fees}' "$RUN/before.json"
echo "Confirm all trading entry points, relay and keeper are stopped and no pending signatures."
read -r -p 'Type FLAT_AND_STOPPED only after confirming: ' answer
test "$answer" = FLAT_AND_STOPPED
node services/deploy/wallet-first-recycle.mjs reclaim
node services/deploy/gate6f-preflight.mjs "$OLD" "$NEW" previous > "$RUN/after.json"
A=$(stat -c '%s' "$OLD")
B=$(stat -c '%s' "$NEW")
jq --argjson a "$A" --argjson b "$B" '
 (.rent.previousBufferRent+.rent.candidateBufferRent+
  ([0,.rent.candidateRent-.rent.previousRent]|max)+
  ((($a/512|ceil)+($b/512|ceil)+200)*.fees.writeFee)+8*.fees.finalizeFee) as $peak |
 {peakLamports:$peak,payerLamports,shortfallLamports:([0,$peak+100000000-.payerLamports]|max),headroomFloor:100000000,executionAuthorized:false}
' "$RUN/after.json"
echo WALLET_FIRST_CAPITAL_RECONCILED
echo "No upgrade or staging performed. Retain the recovery records. Do not retry an ambiguous transaction."
