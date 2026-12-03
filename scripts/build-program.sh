#!/usr/bin/env bash
set -euo pipefail

export RUSTUP_TOOLCHAIN=1.89.0
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install \
  --manifest-path programs/adaptive-perps/Cargo.toml \
  --sbf-out-dir "$PWD/target/deploy" -- --locked
mkdir -p target/idl target/types
anchor idl build -p adaptive_perps \
  -o target/idl/adaptive_perps.json -t target/types/adaptive_perps.ts \
  -- --locked
cmp target/idl/adaptive_perps.json packages/idl/adaptive_perps.json
