#!/usr/bin/env bash
set -euo pipefail

export RUSTUP_TOOLCHAIN=1.89.0
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install \
  --manifest-path programs/adaptive-perps/Cargo.toml \
  --sbf-out-dir "$PWD/target/fixtures" --features gate2-fixtures -- --locked
