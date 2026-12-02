#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ ! -s target/deploy/adaptive_perps.so ]]; then
  (
    export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
    tool_dir="$HOME/.dardo-toolchain"
    if [[ ! -x "$tool_dir/bin/anchor" ]]; then bash scripts/bootstrap-solana-linux.sh "$tool_dir"; fi
    export PATH="$tool_dir/bin:$tool_dir/solana-release/bin:$CARGO_HOME/bin:$PATH"
    export SBF_SDK_PATH="$tool_dir/solana-release/bin/platform-tools-sdk/sbf"
    rustup toolchain install 1.89.0 --profile minimal
    bash scripts/build-program.sh
    cmp target/idl/adaptive_perps.json packages/idl/adaptive_perps.json
  )
fi
export PATH="$HOME/.dardo-toolchain/bin:$HOME/.dardo-toolchain/solana-release/bin:$PATH"
exec node services/deploy/cli.mjs "$@"
