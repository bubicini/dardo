#!/usr/bin/env bash
# Owner-operated DEVNET upgrade only. Requires separate typed approvals.
# Do not rerun after an ambiguous receipt or interrupted upload.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export NODE_USE_ENV_PROXY=1
export DARDO_WALLET_FIRST_PREFLIGHT=1
unset DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY DARDO_UPGRADE_SIGNATURE DARDO_USED_BUFFER
export DARDO_PREVIOUS_ELF="$PWD/.dardo-data/gate6f-devnet-pilot/adaptive_perps.so"
export DARDO_CANDIDATE_ELF="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
export DARDO_PILOT_ELF_SHA=7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234
printf '%s  %s\n' c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b "$DARDO_PREVIOUS_ELF" 95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37 "$PWD/.dardo-data/wallet-first-fixture/adaptive_perps.json" | sha256sum -c
test -z "$(git status --porcelain)"
printf '%s  %s\n' "$DARDO_PILOT_ELF_SHA" "$DARDO_CANDIDATE_ELF" | sha256sum -c
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
export DARDO_UPGRADE_RPC="https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY"
PROGRAM=GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM
PAYER=48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh
AUTHORITY=EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP
CUSTODY="$HOME/.dardo-custody"
PAYER_KEYPAIR="$CUSTODY/dardo-deployer-keypair.json"
UPGRADE_KEYPAIR="$CUSTODY/dardo-upgrade-keypair.json"
test "${1:-}" = "--confirm-devnet"
test -t 0
test -d "$CUSTODY" && test ! -L "$CUSTODY"
test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
for key in "$PAYER_KEYPAIR" "$UPGRADE_KEYPAIR"; do
  test -f "$key" && test ! -L "$key"
  test "$(stat -c '%a:%u' "$key")" = "600:$(id -u)"
done
exec 9< "$CUSTODY"
flock -n 9
test "$(solana --version | awk '{print $2}')" = 4.5.0-rc.1
test "$(solana-keygen pubkey "$PAYER_KEYPAIR")" = "$PAYER"
test "$(solana-keygen pubkey "$UPGRADE_KEYPAIR")" = "$AUTHORITY"
# Do not treat the absence of local processes as proof that remote services stopped.
echo "Stop all trading entry points, relays and keepers (including remote services); reconcile pending signatures."
read -r -p 'Type FLAT_AND_STOPPED after confirming: ' answer
test "$answer" = FLAT_AND_STOPPED
# Accepted local wallet-first build and exact compatible recovery rehearsal are recorded in docs/checkpoints/wallet-first-release.md and the release-acceptance checkpoint.
# Source warmup is required again before reopening trading.
RUN=$(mktemp -d "$CUSTODY/wallet-first-upgrade.XXXXXXXX")
echo "Recovery run directory: $RUN"
trap 'echo "Stopped. Retain the recovery directory and reconcile any buffer or signature before another attempt."' ERR
preflight() { node services/deploy/gate6f-preflight.mjs "$DARDO_PREVIOUS_ELF" "$DARDO_CANDIDATE_ELF" "$@"; }
dardo_solana() { solana --url "$DARDO_UPGRADE_RPC" --commitment finalized --keypair "$PAYER_KEYPAIR" "$@"; }
preflight previous > "$RUN/before.json"
export DARDO_EXPECTED_INVENTORY
DARDO_EXPECTED_INVENTORY=$(jq -er '.inventory.digest' "$RUN/before.json")
# Conservative quote assumes 512-byte chunks, allowance for 100 extra writes,
# and 4 creation/finalization messages per artifact. It is not a CLI fee cap.
A=$(stat -c '%s' "$DARDO_PREVIOUS_ELF")
B=$(stat -c '%s' "$DARDO_CANDIDATE_ELF")
PEAK=$(jq -er --argjson a "$A" --argjson b "$B" '
  .rent.previousBufferRent+.rent.candidateBufferRent+
  ([0,.rent.candidateRent-.rent.previousRent]|max)+
  ((($a/512|ceil)+($b/512|ceil)+200)*.fees.writeFee)+8*.fees.finalizeFee
' "$RUN/before.json")
BALANCE=$(jq -er '.payerLamports' "$RUN/before.json")
jq '{current,inventory,payerLamports,rent,fees}' "$RUN/before.json"
echo "Estimated conservative peak working capital (Devnet lamports): $PEAK"
if (( BALANCE < PEAK + 100000000 )); then
  node services/deploy/wallet-first-recycle.mjs quote
  echo "Insufficient Devnet capital. Recycle verified obsolete buffers separately, or fund only the remaining shortfall. No staging attempted."
  exit 2
fi
echo "NONPRODUCTION WALLET-FIRST DEVNET PILOT. Devnet test SOL only. Never deploy this ELF to Mainnet."
echo "Both exact-size buffers will be staged; recovery buffer will be retained."
echo "Recovery is the exact compatible c7eeb447 pilot, NOT either historical V1 ELF. Never downgrade to V1."
echo "CLI requests are not included in the SQLite meter; no paid RPC overage may be enabled."
read -r -p "Type STAGE $PEAK to authorize this Devnet estimate: " answer
test "$answer" = "STAGE $PEAK"
preflight previous > "$RUN/before-stage.json"
# No fee/rent increases after the quote.
jq -e --slurpfile before "$RUN/before.json" '
  .payerLamports >= $before[0].payerLamports and .rent == $before[0].rent and .fees == $before[0].fees
' "$RUN/before-stage.json" >/dev/null
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN/candidate-buffer.json" >/dev/null
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN/recovery-buffer.json" >/dev/null
CANDIDATE_BUFFER=$(solana-keygen pubkey "$RUN/candidate-buffer.json")
RECOVERY_BUFFER=$(solana-keygen pubkey "$RUN/recovery-buffer.json")
printf '%s\n' "$CANDIDATE_BUFFER" > "$RUN/candidate-address"
printf '%s\n' "$RECOVERY_BUFFER" > "$RUN/recovery-address"
dardo_solana program write-buffer "$DARDO_CANDIDATE_ELF" --buffer "$RUN/candidate-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json > "$RUN/candidate-upload.json"
preflight previous candidate "$CANDIDATE_BUFFER" > "$RUN/candidate-verified.json"
dardo_solana program write-buffer "$DARDO_PREVIOUS_ELF" --buffer "$RUN/recovery-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json > "$RUN/recovery-upload.json"
preflight previous previous "$RECOVERY_BUFFER" > "$RUN/recovery-verified.json"
preflight previous candidate "$CANDIDATE_BUFFER" > "$RUN/before-upgrade.json"
jq -e '.unsignedUpgrade.staged=="candidate"' "$RUN/before-upgrade.json" >/dev/null
echo "Candidate and recovery buffers verified, exact unsigned upgrade simulated."
read -r -p 'Type UPGRADE_DEVNET_WALLET_FIRST to sign the upgrade: ' answer
test "$answer" = UPGRADE_DEVNET_WALLET_FIRST
preflight previous previous "$RECOVERY_BUFFER" > "$RUN/recovery-final.json"
preflight previous candidate "$CANDIDATE_BUFFER" > "$RUN/upgrade-final.json"
jq -e --slurpfile before "$RUN/before.json" '.fees.finalizeFee==$before[0].fees.finalizeFee and .rent==$before[0].rent' "$RUN/upgrade-final.json" >/dev/null
printf '%s\n' "$CANDIDATE_BUFFER" > "$RUN/upgrade-attempt"
dardo_solana program upgrade "$CANDIDATE_BUFFER" "$PROGRAM" --fee-payer "$PAYER_KEYPAIR" \
  --upgrade-authority "$UPGRADE_KEYPAIR" --output json > "$RUN/upgrade-receipt.json"
DARDO_UPGRADE_SIGNATURE=$(jq -er '.signature' "$RUN/upgrade-receipt.json") \
  DARDO_USED_BUFFER="$CANDIDATE_BUFFER" preflight candidate > "$RUN/after-upgrade.json"
jq '{current,receipt,inventory,payerLamports}' "$RUN/after-upgrade.json"
echo "WALLET_FIRST_DEVNET_UPGRADE_VERIFIED"
echo "Recovery buffer retained: $RECOVERY_BUFFER"
echo "Keep trading stopped until the finalized receipt is reviewed and the authenticated oracle/keeper recover. Do not enable wallet-close flag until exact deployment is verified."
