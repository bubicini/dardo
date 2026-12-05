#!/usr/bin/env bash
# In-memory fixture candidate only. No RPC, signer files or deployment.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
test -z "$(git status --porcelain)"
cargo test --locked -p adaptive-perps --lib
OUT="$PWD/.dardo-data/hybrid-h31-fixture"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features hybrid-devnet-candidate,gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so" node --test tests/integration/hybrid-custody.test.cjs tests/integration/hybrid-trade.test.cjs tests/integration/hybrid-pair.test.cjs tests/integration/hybrid-partial.test.cjs
sha256sum "$OUT/adaptive_perps.so" "$OUT/adaptive_perps.json"
echo HYBRID_H31_FIXTURE_LOCAL_PASS
bash scripts/hybrid-h31-live-verify.sh
echo HYBRID_H31_LOCAL_PASS
