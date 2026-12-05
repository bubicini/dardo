#!/usr/bin/env bash
# H5.3a: stage ONLY an exact wallet-first recovery buffer on Devnet.
# No program upgrade, buffer close, migration, or worker restart.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "${1:-}" = "--stage-devnet" && test "$#" = 1
test -t 0
test -z "$(git status --porcelain)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE
CUSTODY="$HOME/.dardo-custody"
RUN="$CUSTODY/hybrid-wallet-first-recovery-v1"
PAYER_KEYPAIR="$CUSTODY/dardo-deployer-keypair.json"
UPGRADE_KEYPAIR="$CUSTODY/dardo-upgrade-keypair.json"
PAYER=48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh
AUTHORITY=EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP
ELF="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
printf '%s  %s\n' 7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234 "$ELF" c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b "$PWD/.dardo-data/gate6f-devnet-pilot/adaptive_perps.so" | sha256sum -c -
test -d "$CUSTODY" && test ! -L "$CUSTODY"
test "$(stat -c '%a:%u' "$CUSTODY")" = "700:$(id -u)"
for key in "$PAYER_KEYPAIR" "$UPGRADE_KEYPAIR"; do
  test -f "$key" && test ! -L "$key"
  test "$(stat -c '%a:%u' "$key")" = "600:$(id -u)"
done
exec 9< "$CUSTODY"
flock -n 9
if [[ -e "$RUN" || -L "$RUN" ]]; then
  echo "H53A_BLOCKED: existing recovery run. Do not retry, remove or regenerate its key; reconcile it first." >&2
  exit 2
fi
test "$(solana --version | awk '{print $2}')" = 4.5.0-rc.1
test "$(solana-keygen pubkey "$PAYER_KEYPAIR")" = "$PAYER"
test "$(solana-keygen pubkey "$UPGRADE_KEYPAIR")" = "$AUTHORITY"
node --check services/deploy/hybrid-recovery-buffer.mjs
inspect() { node --experimental-strip-types services/deploy/hybrid-recovery-buffer.mjs "$@"; }
QUOTE=$(inspect before)
printf '%s\n' "$QUOTE"
ESTIMATE=$(jq -er '.estimatedStageLamports' <<<"$QUOTE")
BALANCE=$(jq -er '.payerLamports' <<<"$QUOTE")
HEADROOM=$(jq -er '.headroom' <<<"$QUOTE")
if (( BALANCE < ESTIMATE + HEADROOM )); then
  echo "H53A_BLOCKED: insufficient finalized Devnet balance. No buffer created."
  exit 2
fi
echo "Only exact wallet-first recovery buffer, on Devnet. Old c7 recovery retained; current program unchanged."
echo "Estimated stage rent + fees: $ESTIMATE lamports. Not a hard CLI fee cap. Existing free Helius quota only; no paid overage."
read -r -p "Type STAGE_RECOVERY $ESTIMATE to authorize this estimate: " answer
test "$answer" = "STAGE_RECOVERY $ESTIMATE"
mkdir -m 700 "$RUN"
trap 'echo "H53A_STOPPED: retain $RUN; do not retry or delete the recovery key. Reconcile the buffer first." >&2' ERR
printf '%s\n' "$QUOTE" > "$RUN/before.json"
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN/recovery-buffer.json" >/dev/null
BUFFER=$(solana-keygen pubkey "$RUN/recovery-buffer.json")
printf '%s\n' "$BUFFER" > "$RUN/recovery-address"
inspect absent "$BUFFER" > "$RUN/before-stage.json"
jq -e --slurpfile before "$RUN/before.json" '
  .installed==$before[0].installed and .prior==$before[0].prior and
  .replacementRent==$before[0].replacementRent and .writeFee==$before[0].writeFee and
  .estimatedStageLamports==$before[0].estimatedStageLamports and .payerLamports>=.estimatedStageLamports+.headroom
' "$RUN/before-stage.json" >/dev/null
printf '%s\n' "$BUFFER" > "$RUN/stage-attempt"
sync -f "$RUN"
echo "Staging one replacement buffer: $BUFFER"
# Prior accepted CLI path; unlike read-only inspection, CLI calls are not metered
# by the shared SQLite governor. Do not enable paid overage.
if ! solana --url "https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY" --commitment finalized --keypair "$PAYER_KEYPAIR" \
  program write-buffer "$ELF" --buffer "$RUN/recovery-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json \
  > "$RUN/upload.json" 2> "$RUN/upload-private.log"; then
  echo "H53A_BLOCKED: buffer upload interrupted or rejected. Keep run directory; do not rerun." >&2
  exit 2
fi
inspect verified "$BUFFER" > "$RUN/verified.json"
jq -e --slurpfile before "$RUN/before-stage.json" '
 .installed==$before[0].installed and .prior==$before[0].prior and .verified!=null and
 .payerLamports<= $before[0].payerLamports
' "$RUN/verified.json" >/dev/null
sync -f "$RUN"
cat "$RUN/verified.json"
echo "HYBRID_H53A_WALLET_FIRST_RECOVERY_BUFFER_VERIFIED"
echo "Old recovery retained. No program upgrade or recycle performed. Run directory: $RUN"
