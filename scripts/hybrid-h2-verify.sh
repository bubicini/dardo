#!/usr/bin/env bash
# Local builds/tests only. Preserve deployed ELF, existing workers, and custody.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
test -z "$(git status --porcelain)"
node --experimental-strip-types --test tests/hybrid/*.test.mjs
cargo test --locked -p adaptive-perps --lib state::hybrid::tests
OUT="$PWD/.dardo-data/hybrid-h2-candidate"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features hybrid-devnet-candidate -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so" node --test tests/integration/hybrid-custody.test.cjs
sha256sum "$OUT/adaptive_perps.so" "$OUT/adaptive_perps.json"
echo HYBRID_H2_CUSTODY_LOCAL_PASS
