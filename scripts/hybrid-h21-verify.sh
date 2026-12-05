#!/usr/bin/env bash
# Local verification only. No deployment or access to signer files.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
test -z "$(git status --porcelain)"
cargo test --locked -p adaptive-perps --lib
OUT="$PWD/.dardo-data/hybrid-h21-fixture"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features hybrid-devnet-candidate,gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so" node --test tests/integration/hybrid-custody.test.cjs tests/integration/hybrid-trade.test.cjs
sha256sum "$OUT/adaptive_perps.so" "$OUT/adaptive_perps.json"
echo HYBRID_H21_FIXTURE_LOCAL_PASS
