#!/usr/bin/env bash
set -euo pipefail

sbf_options=()
if [[ -n "${SBF_SDK_PATH:-}" ]]; then
  sbf_options+=(--skip-tools-install)
fi

export RUSTUP_TOOLCHAIN=1.89.0
anchor build --no-idl -- "${sbf_options[@]}" -- --locked
mkdir -p target/idl target/types
anchor idl build -p adaptive_perps \
  -o target/idl/adaptive_perps.json -t target/types/adaptive_perps.ts \
  -- --locked
