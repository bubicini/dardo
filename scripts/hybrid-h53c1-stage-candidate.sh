#!/usr/bin/env bash
# H5.3c1: upload exact hybrid candidate and simulate loader upgrade ONLY.
# No upgrade, market migration, activation, or service restart.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1 && test "$1" = "--stage-devnet"
test -t 0
test -z "$(git status --porcelain)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE DARDO_EXPECTED_INVENTORY
CUSTODY="$HOME/.dardo-custody"
RECOVERY="$CUSTODY/hybrid-wallet-first-recovery-v1"
RUN="$CUSTODY/hybrid-candidate-stage-v1"
PAYER_KEYPAIR="$CUSTODY/dardo-deployer-keypair.json"
UPGRADE_KEYPAIR="$CUSTODY/dardo-upgrade-keypair.json"
PAYER=48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh
AUTHORITY=EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP
OLD="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
NEW="$PWD/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.so"
printf '%s  %s\n' 7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234 "$OLD" ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057 "$NEW" 95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37 "$PWD/.dardo-data/wallet-first-fixture/adaptive_perps.json" 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348 "$PWD/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.json" | sha256sum -c -
for dir in "$CUSTODY" "$RECOVERY"; do
  test -d "$dir" && test ! -L "$dir"
  test "$(stat -c '%a:%u' "$dir")" = "700:$(id -u)"
done
for key in "$PAYER_KEYPAIR" "$UPGRADE_KEYPAIR" "$RECOVERY/recycle-finalized.json"; do
  test -f "$key" && test ! -L "$key"
  test "$(stat -c '%a:%u' "$key")" = "600:$(id -u)"
done
jq -e '.oldLamports==0 and .replacement.address=="BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj" and .installed.slot==529549312' "$RECOVERY/recycle-finalized.json" >/dev/null
exec 9< "$CUSTODY"
flock -n 9
if [[ -e "$RUN" || -L "$RUN" ]]; then
  echo "H53C1_BLOCKED: existing candidate run. Do not rerun or delete its files; reconcile first."
  exit 2
fi
test "$(solana --version | awk '{print $2}')" = 4.5.0-rc.1
test "$(solana-keygen pubkey "$PAYER_KEYPAIR")" = "$PAYER"
test "$(solana-keygen pubkey "$UPGRADE_KEYPAIR")" = "$AUTHORITY"
node --check services/deploy/hybrid-candidate-preflight.mjs
preflight() { node services/deploy/hybrid-candidate-preflight.mjs "$OLD" "$NEW" "$@"; }
QUOTE=$(preflight quote)
printf '%s\n' "$QUOTE"
jq -e '.inventory.openPositions==0 and .inventoryBlocker==null and .quote.shortfallLamports==0' <<<"$QUOTE" >/dev/null
export DARDO_EXPECTED_INVENTORY
DARDO_EXPECTED_INVENTORY=$(jq -er '.inventory.digest' <<<"$QUOTE")
PEAK=$(jq -er '.quote.peakLamports' <<<"$QUOTE")
echo "DEVNET candidate upload only, not a program upgrade. Maintain trading/relay/keeper freeze."
echo "All trading entry points and services must be stopped; do not proceed if pending signatures are unresolved."
read -r -p 'Type FLAT_AND_STOPPED only if all services are stopped and pending signatures reconciled: ' answer
test "$answer" = "FLAT_AND_STOPPED"
echo "Conservative combined candidate stage + later upgrade estimate: $PEAK lamports. CLI fees not hard capped; free quota only."
read -r -p "Type STAGE_HYBRID $PEAK to authorize candidate upload only: " answer
test "$answer" = "STAGE_HYBRID $PEAK"
mkdir -m 700 "$RUN"
trap 'echo "H53C1_STOPPED: retain $RUN and reconcile candidate. Do not retry or delete files." >&2' ERR
printf '%s\n' "$QUOTE" > "$RUN/before.json"
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN/candidate-buffer.json" >/dev/null
BUFFER=$(solana-keygen pubkey "$RUN/candidate-buffer.json")
printf '%s\n' "$BUFFER" > "$RUN/candidate-address"
preflight absent "$BUFFER" > "$RUN/before-stage.json"
jq -e --slurpfile before "$RUN/before.json" '
 .current==$before[0].current and .recovery==$before[0].recovery and .inventory.digest==$before[0].inventory.digest and
 .rent==$before[0].rent and .fees==$before[0].fees and .quote.shortfallLamports==0
' "$RUN/before-stage.json" >/dev/null
printf '%s\n' "$BUFFER" > "$RUN/stage-attempt"
sync -f "$RUN"
echo "Staging exact hybrid candidate buffer: $BUFFER"
if ! solana --url "https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY" --commitment finalized --keypair "$PAYER_KEYPAIR" \
  program write-buffer "$NEW" --buffer "$RUN/candidate-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json \
  > "$RUN/upload.json" 2> "$RUN/upload-private.log"; then
  echo "H53C1_BLOCKED: upload interrupted or rejected. Retain run directory; no retry." >&2
  exit 2
fi
preflight staged "$BUFFER" > "$RUN/verified.json"
jq -e --slurpfile before "$RUN/before-stage.json" '
 .current==$before[0].current and .recovery==$before[0].recovery and .inventory.digest==$before[0].inventory.digest and
 .staged!=null and .quote.shortfallLamports==0
' "$RUN/verified.json" >/dev/null
sync -f "$RUN"
cat "$RUN/verified.json"
echo HYBRID_H53C1_CANDIDATE_STAGED_AND_UPGRADE_SIMULATED
echo "No upgrade performed. Keep both buffers and services stopped. Run directory: $RUN"
