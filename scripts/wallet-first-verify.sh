#!/usr/bin/env bash
# Focused wallet-first checks only; no RPC credentials, transactions, upgrade or mainnet writes.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
unset DARDO_WALLET_CLOSE_CANDIDATE
test -z "$(git status --porcelain)"
node --experimental-strip-types --test tests/fixtures/wallet-opening-budget.test.mjs tests/fixtures/wallet-close-wire.test.mjs
pnpm --filter @adaptive-perps/web typecheck
echo WALLET_FIRST_TYPES_AND_WIRE_PASS
OUT="$PWD/.dardo-data/wallet-first-fixture"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_PROFIT_IDL="$OUT/adaptive_perps.json" DARDO_PROFIT_FIXTURE_ELF="$OUT/adaptive_perps.so" node --experimental-strip-types --test tests/integration/wallet-close.test.cjs
echo WALLET_FIRST_LOCAL_SETTLEMENT_PASS
# Preserve deployed artifacts. A nonfixture candidate is distinct, not approved for deployment.
PILOT="$PWD/.dardo-data/wallet-first-pilot"
mkdir -p "$PILOT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$PILOT" --features devnet-troll-pilot -- --locked
DARDO_PILOT_IDL="$OUT/adaptive_perps.json" DARDO_PILOT_ELF="$PILOT/adaptive_perps.so" DARDO_PILOT_EXPECT=1 DARDO_PILOT_WALLET_CLOSE=1 node --experimental-strip-types --test tests/integration/devnet-100x-pilot.test.cjs
sha256sum "$PILOT/adaptive_perps.so" "$OUT/adaptive_perps.json"
wc -c "$PILOT/adaptive_perps.so"
echo WALLET_FIRST_CANDIDATE_LOCAL_PASS
