#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ "${1:-}" == deploy || "${1:-}" == resume || "${1:-}" == smoke ]]; then
  echo "Gate 4C writes are paused for SBPFv3 review. Use scripts/preflight-sbpfv3.sh for read-only preflight." >&2
  exit 1
fi
if [[ ! -s target/deploy/adaptive_perps.so ]]; then
  (
    export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
    export PATH="$CARGO_HOME/bin:$PATH"
    if ! command -v rustup >/dev/null 2>&1; then
      [[ "$(uname -s)/$(uname -m)" == Linux/x86_64 ]] || {
        echo "Install Rustup for this platform before building Dardo." >&2; exit 1;
      }
      echo "Rustup missing; installing from the official Rust project (no sudo, no shell profile changes)." >&2
      installer=$(mktemp)
      trap 'rm -f -- "$installer"' EXIT
      curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location --retry 2 https://sh.rustup.rs -o "$installer"
      sh "$installer" -y --profile minimal --default-toolchain none --no-modify-path
      rm -f -- "$installer"
      trap - EXIT
    fi
    command -v rustup >/dev/null 2>&1 || { echo "Rustup installation failed; host toolchain unavailable." >&2; exit 1; }
    rustup toolchain install 1.89.0 --profile minimal
    rustup run 1.89.0 rustc --version
    tool_dir="$HOME/.dardo-toolchain"
    if [[ ! -x "$tool_dir/bin/anchor" || ! -x "$tool_dir/solana-release/bin/solana" || ! -d "$tool_dir/platform-tools" ]]; then
      bash scripts/bootstrap-solana-linux.sh "$tool_dir"
    fi
    export PATH="$tool_dir/bin:$tool_dir/solana-release/bin:$CARGO_HOME/bin:$PATH"
    export SBF_SDK_PATH="$tool_dir/solana-release/bin/platform-tools-sdk/sbf"
    bash scripts/build-program.sh
    cmp target/idl/adaptive_perps.json packages/idl/adaptive_perps.json
  )
fi
export PATH="$HOME/.dardo-toolchain/bin:$HOME/.dardo-toolchain/solana-release/bin:$PATH"
if [[ "${1:-}" == deploy || "${1:-}" == resume ]]; then
  exec 9<"$HOME/.dardo-custody"
  flock --exclusive --nonblock --conflict-exit-code 75 9 || {
    result=$?
    if [[ "$result" == 75 ]]; then echo "Another Gate 4C uploader holds the custody lock." >&2; fi
    exit "$result"
  }
  export DARDO_DEPLOY_LOCK=1
fi
exec node services/deploy/cli.mjs "$@"
