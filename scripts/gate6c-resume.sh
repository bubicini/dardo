#!/usr/bin/env bash
# Resume after exact 881ecf3 owner PASS: Node, TS, Rust and SBF/IDL.
# Rebuild changed Rust/IDL and run the failed integration, then the
# outstanding consolidated regressions and isolated production build.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export RUSTUP_TOOLCHAIN=1.89.0
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
OUT="$PWD/.dardo-data/profit-review-v2"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_PROFIT_IDL="$OUT/adaptive_perps.json" DARDO_PROFIT_FIXTURE_ELF="$OUT/adaptive_perps.so" node --experimental-strip-types --test tests/integration/profit-reserve.test.cjs
echo GATE6C_FOCUSED_INTEGRATION_PASS
node --experimental-strip-types --test tests/fixtures/{terminal-rpc,history,signing,terminal}.test.mjs tests/market-data/*.test.mjs tests/live/live.test.mjs
PROD="$PWD/.dardo-data/gate6c-production"
mkdir -p "$PROD"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$PROD" -- --locked
sha256sum "$PROD/adaptive_perps.so"
if test -f target/deploy/adaptive_perps.so && printf '%s  %s\n' af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b target/deploy/adaptive_perps.so | sha256sum -c --status; then
  node --test tests/integration/gate6b.test.cjs
else
  echo GATE6B_DEPLOYED_ARTIFACT_NOT_PRESENT
fi
pnpm build:web
echo GATE6C_LOCAL_CANDIDATE_COMPLETE
