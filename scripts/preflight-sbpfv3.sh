#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tool_dir="${DARDO_SBPFV3_TOOLS:-$HOME/.dardo-toolchain-sbpfv3}"
if [[ ! -x "$tool_dir/bin/cargo-build-sbf" || ! -x "$tool_dir/bin/anchor" ]]; then
  bash scripts/bootstrap-sbpfv3-linux.sh "$tool_dir"
fi
export PATH="$tool_dir/bin:$tool_dir/solana-release/bin:$HOME/.cargo/bin:$PATH"
pnpm install --frozen-lockfile
unset SBF_SDK_PATH
bash scripts/build-program.sh
node services/deploy/preflight-sbpfv3.mjs
