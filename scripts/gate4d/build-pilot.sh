#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077

export RUSTUP_TOOLCHAIN=1.89.0
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
out="$PWD/target/gate4d"
mkdir -p "$out/exit"
stage=$(mktemp -d "$out/build.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
build() {
  local destination=$1
  shift
  mkdir -p "$destination"
  cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install \
    --manifest-path programs/adaptive-perps/Cargo.toml \
    --sbf-out-dir "$destination" "$@" -- --locked
}
# The tool emits an incidental keypair into the staging directory. Only the ELF
# is retained and both targets declare the original program address.
build "$stage/pilot" --features gate4d-pilot
build "$stage/exit"
anchor idl build -p adaptive_perps -o "$stage/idl.json" -t "$stage/idl.ts" -- --locked
cmp "$stage/idl.json" packages/idl/pilot/adaptive_perps.json
cmp "$stage/idl.ts" packages/idl/pilot/adaptive_perps.ts
mv -- "$stage/pilot/adaptive_perps.so" "$out/adaptive_perps.so"
mv -- "$stage/exit/adaptive_perps.so" "$out/exit/adaptive_perps.so"
sha256sum "$out/adaptive_perps.so" "$out/exit/adaptive_perps.so" packages/idl/pilot/adaptive_perps.json
