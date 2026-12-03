#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

# This review branch keeps the operational Gate 4C build at the deployed tree.
# Gate 4D and its exit-only binary are built by pnpm build:pilot instead.
gate4c=4a234bbec5010abfac83cf2f0582fa11a75660ed
if ! git cat-file -e "$gate4c^{commit}" 2>/dev/null; then
  git fetch --no-tags --depth=1 origin "$gate4c"
fi
root=$PWD
mkdir -p target/deploy target/idl target/types
stage=$(mktemp -d "$root/target/gate4c-build.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT

git archive "$gate4c" Cargo.toml Cargo.lock rust-toolchain.toml programs/adaptive-perps packages/idl | tar -x -C "$stage"
export RUSTUP_TOOLCHAIN=1.89.0
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
(
  cd "$stage"
  CARGO_TARGET_DIR="$root/target" cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install \
    --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$stage" -- --locked
)
node --input-type=module - "$stage" <<'JS'
import { readFileSync } from "node:fs";
import { verifyCandidate } from "./services/deploy/sbpfv3-candidate.mjs";
const dir = process.argv[2];
verifyCandidate(readFileSync(dir + "/adaptive_perps.so"), readFileSync(dir + "/packages/idl/adaptive_perps.json"));
JS
cmp "$stage/packages/idl/adaptive_perps.json" packages/idl/adaptive_perps.json
cmp "$stage/packages/idl/adaptive_perps.ts" packages/idl/adaptive_perps.ts
mv -- "$stage/adaptive_perps.so" target/deploy/adaptive_perps.so
cp "$stage/packages/idl/adaptive_perps.json" target/idl/adaptive_perps.json
cp "$stage/packages/idl/adaptive_perps.ts" target/types/adaptive_perps.ts
