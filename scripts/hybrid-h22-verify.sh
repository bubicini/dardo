#!/usr/bin/env bash
# H2.2 no network, no signer files or deploy. Isolated non-fixture candidate.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
test -z "$(git status --porcelain)"
cargo test --locked -p adaptive-perps --lib
OUT="$PWD/.dardo-data/hybrid-h22-nonfixture"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features hybrid-devnet-candidate,devnet-troll-pilot -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
export DARDO_PILOT_IDL="$DARDO_HYBRID_IDL" DARDO_PILOT_ELF="$DARDO_HYBRID_ELF" DARDO_PILOT_EXPECT=1 DARDO_PILOT_WALLET_CLOSE=1
node --experimental-strip-types --test tests/integration/hybrid-custody.test.cjs tests/integration/hybrid-live.test.cjs tests/integration/devnet-100x-pilot.test.cjs
sha256sum "$DARDO_HYBRID_ELF" "$DARDO_HYBRID_IDL"
echo HYBRID_H22_NONFIXTURE_LOCAL_PASS
