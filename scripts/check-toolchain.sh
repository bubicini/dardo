#!/usr/bin/env bash
set -euo pipefail

check() {
  local expected="$1"
  shift
  local output
  output=$("$@")
  printf '%s\n' "$output"
  if [[ "$output" != "$expected"* ]]; then
    printf 'Expected %s to report %s\n' "$1" "$expected" >&2
    return 1
  fi
}

git --version
check 'rustc 1.89.0' rustc --version
check 'cargo 1.89.0' cargo --version
check 'solana-cli 4.5.0-rc.1' solana --version
check 'cargo-build-sbf 4.3.0' cargo-build-sbf --version
check 'anchor-cli 0.32.1' anchor --version
check 'v24.22.3' node --version
check '10.33.0' pnpm --version
python3 --version
