#!/usr/bin/env bash
set -euo pipefail

if [[ ! -s target/deploy/adaptive_perps.so || ! -s target/idl/adaptive_perps.json ]]; then
  echo "Run pnpm build:program first." >&2
  exit 1
fi
if curl --noproxy '*' -sS --max-time 1 -o /dev/null http://127.0.0.1:3899 2>/dev/null; then
  echo "Port 3899 is already in use." >&2
  exit 1
fi

test_dir=$(mktemp -d)
validator_pid=
cleanup() {
  local exit_status=$?
  if [[ -n "$validator_pid" ]]; then
    kill "$validator_pid" 2>/dev/null || true
    wait "$validator_pid" 2>/dev/null || true
  fi
  if [[ "$exit_status" != 0 && -f "$test_dir/validator.log" ]]; then
    tail -20 "$test_dir/validator.log" >&2
  fi
  rm -rf -- "$test_dir"
}
trap cleanup EXIT

export LOCAL_VALIDATOR_KEYPAIR="$test_dir/authority.json"
solana-keygen new --silent --no-bip39-passphrase --outfile "$LOCAL_VALIDATOR_KEYPAIR" >/dev/null
authority=$(solana-keygen pubkey "$LOCAL_VALIDATOR_KEYPAIR")
program=$(node -p "require('./target/idl/adaptive_perps.json').address")

RAYON_NUM_THREADS=2 solana-test-validator \
  --ledger "$test_dir/ledger" --limit-ledger-size 10000 \
  --bind-address 127.0.0.1 --rpc-port 3899 --faucet-port 9901 \
  --dynamic-port-range 3910-3940 --mint "$authority" \
  --upgradeable-program "$program" target/deploy/adaptive_perps.so "$authority" \
  > "$test_dir/validator.log" 2>&1 &
validator_pid=$!

for attempt in {1..40}; do
  if [[ "$(curl --noproxy '*' --silent --fail --max-time 1 http://127.0.0.1:3899/health)" == ok ]]; then
    node --test tests/validator/*.test.cjs
    exit
  fi
  kill -0 "$validator_pid"
  sleep 1
done
echo "The local validator did not become healthy." >&2
exit 1
