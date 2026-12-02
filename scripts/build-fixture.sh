#!/usr/bin/env bash
set -euo pipefail

sbf_options=()
if [[ -n "${SBF_SDK_PATH:-}" ]]; then
  sbf_options+=(--skip-tools-install)
fi

cargo build-sbf "${sbf_options[@]}" \
  --manifest-path programs/adaptive-perps/Cargo.toml \
  --sbf-out-dir "$(pwd)/target/fixtures" --features gate2-fixtures -- --locked
