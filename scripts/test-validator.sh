#!/usr/bin/env bash
set -euo pipefail

if [[ ! -s target/fixtures/adaptive_perps.so || ! -s target/idl/adaptive_perps.json ]]; then
  echo "Run pnpm build:program and pnpm build:fixture first." >&2
  exit 1
fi
if curl --noproxy '*' -sS --max-time 1 -o /dev/null http://127.0.0.1:3899 2>/dev/null; then
  echo "Port 3899 is already in use." >&2
  exit 1
fi

test_dir=$(mktemp -d)
validator_pid=
web_pid=
cleanup() {
  local exit_status=$?
  if [[ -n "$web_pid" ]]; then
    kill "$web_pid" 2>/dev/null || true
    wait "$web_pid" 2>/dev/null || true
  fi
  if [[ -n "$validator_pid" ]]; then
    kill "$validator_pid" 2>/dev/null || true
    wait "$validator_pid" 2>/dev/null || true
  fi
  if [[ "$exit_status" != 0 && -f "$test_dir/validator.log" ]]; then
    tail -20 "$test_dir/validator.log" >&2
    if [[ -f "$test_dir/ledger/validator.log" ]]; then tail -20 "$test_dir/ledger/validator.log" >&2; fi
    if [[ -f "$test_dir/web.log" ]]; then tail -20 "$test_dir/web.log" >&2; fi
  fi
  rm -rf -- "$test_dir"
}
trap cleanup EXIT

export LOCAL_VALIDATOR_KEYPAIR="$test_dir/authority.json"
solana-keygen new --silent --no-bip39-passphrase --outfile "$LOCAL_VALIDATOR_KEYPAIR" >/dev/null
authority=$(solana-keygen pubkey "$LOCAL_VALIDATOR_KEYPAIR")
program=$(node -p "require('./target/idl/adaptive_perps.json').address")
validator_args=(--upgradeable-program "$program" target/fixtures/adaptive_perps.so "$authority")
test_files=(tests/validator/*.test.cjs tests/validator/*.test.mjs)
export LOCAL_LEGACY_BUFFER
LOCAL_LEGACY_BUFFER=$(node tests/validator/seed-legacy-buffer.mjs "$test_dir/legacy-buffer.json" "$authority")
if [[ "${DARDO_RECOVERY_ONLY:-0}" == 1 ]]; then
  validator_args=(--ticks-per-slot 8)
  test_files=(tests/validator/recovery.test.mjs)
elif [[ "${DARDO_MARKETS_ONLY:-0}" == 1 ]]; then
  test_files=(tests/validator/markets.test.cjs)
fi

RAYON_NUM_THREADS=2 solana-test-validator \
  --ledger "$test_dir/ledger" --limit-blockstore-size 10000 \
  --bind-address 127.0.0.1 --rpc-port 3899 --gossip-port 3903 --faucet-port 9901 \
  --dynamic-port-range 3910-3940 --mint "$authority" \
  --account "$LOCAL_LEGACY_BUFFER" "$test_dir/legacy-buffer.json" "${validator_args[@]}" \
  > "$test_dir/validator.log" 2>&1 &
validator_pid=$!

if [[ "${DARDO_VERIFY_UI:-0}" == 1 ]]; then
  if curl --noproxy '*' -sS --max-time 1 -o /dev/null http://127.0.0.1:3101 2>/dev/null; then
    echo "Port 3101 is already in use." >&2
    exit 1
  fi
  DARDO_LOCAL_READS=1 node apps/web/node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 --port 3101 \
    > "$test_dir/web.log" 2>&1 &
  web_pid=$!
fi

for attempt in {1..40}; do
  if [[ "$(curl --noproxy '*' --silent --fail --max-time 1 http://127.0.0.1:3899/health)" == ok ]]; then
    if [[ -n "$web_pid" ]]; then
      kill -0 "$web_pid"
      if ! curl --noproxy '*' --silent --fail --max-time 2 -o /dev/null http://127.0.0.1:3101; then
        sleep 1
        continue
      fi
    fi
    node --test "${test_files[@]}"
    exit
  fi
  kill -0 "$validator_pid"
  sleep 1
done
echo "The local validator did not become healthy." >&2
exit 1
