#!/usr/bin/env bash
# Only exact accepted artifacts; no signer, no upload, no deployment.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export NODE_USE_ENV_PROXY=1 DARDO_WALLET_FIRST_PREFLIGHT=1
unset DARDO_WALLET_CLOSE_CANDIDATE DARDO_UPGRADE_SIGNATURE DARDO_USED_BUFFER DARDO_EXPECTED_INVENTORY
export DARDO_PREVIOUS_ELF="$PWD/.dardo-data/gate6f-devnet-pilot/adaptive_perps.so"
export DARDO_CANDIDATE_ELF="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
printf '%s  %s\n' c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b "$DARDO_PREVIOUS_ELF" 7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234 "$DARDO_CANDIDATE_ELF" 95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37 "$PWD/.dardo-data/wallet-first-fixture/adaptive_perps.json" | sha256sum -c
test -z "$(git status --porcelain)"
test "$(stat -c '%s' "$DARDO_CANDIDATE_ELF")" = 777920
# Exact compatible old/new pair; local loader only, no live extension.
node --experimental-strip-types --test tests/operations/gate6f-rehearsal.test.cjs
echo WALLET_FIRST_COMPATIBLE_RECOVERY_PASS
OUT=$(mktemp -d "$PWD/.dardo-data/wallet-first-preflight.XXXXXXXX")
node services/deploy/gate6f-preflight.mjs "$DARDO_PREVIOUS_ELF" "$DARDO_CANDIDATE_ELF" previous > "$OUT/before.json"
jq '{current,inventory,payerLamports,rent,fees}' "$OUT/before.json"
A=$(stat -c '%s' "$DARDO_PREVIOUS_ELF")
B=$(stat -c '%s' "$DARDO_CANDIDATE_ELF")
jq --argjson a "$A" --argjson b "$B" '
  (.rent.previousBufferRent+.rent.candidateBufferRent+
   ([0,.rent.candidateRent-.rent.previousRent]|max)+
   ((($a/512|ceil)+($b/512|ceil)+200)*.fees.writeFee)+8*.fees.finalizeFee) as $peak |
  {peakLamports:$peak,payerLamports,shortfallLamports:([0,$peak+100000000-.payerLamports]|max),headroomFloor:100000000,executionAuthorized:false}
' "$OUT/before.json"
echo WALLET_FIRST_RELEASE_PREFLIGHT_COMPLETE
echo "No chain writes. Quote only; do not fund or stage until reviewed."
