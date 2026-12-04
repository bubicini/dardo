#!/usr/bin/env bash
# Local candidate only; never deploy, sign a real transaction or read secrets.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export RUSTUP_TOOLCHAIN=1.89.0
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
for tool in cargo rustc cargo-build-sbf anchor pnpm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "TOOLCHAIN_MISSING $tool"
    exit 1
  fi
done
cargo --version | grep '^cargo 1\.89\.0'
rustc --version | grep '^rustc 1\.89\.0'
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
anchor --version | grep '^anchor-cli 0\.32\.1'
node --experimental-strip-types --test tests/market-data/risk-envelope.test.mjs tests/fixtures/profit-review.test.mjs
pnpm --filter @adaptive-perps/sdk typecheck
pnpm --filter @adaptive-perps/web typecheck
cargo test --locked -p adaptive-perps --lib
OUT="$PWD/.dardo-data/profit-review-v2"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features gate2-fixtures -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
DARDO_PROFIT_IDL="$OUT/adaptive_perps.json" DARDO_PROFIT_FIXTURE_ELF="$OUT/adaptive_perps.so" node --experimental-strip-types --test tests/integration/profit-reserve.test.cjs
echo "LOCAL_PROFIT_CANDIDATE_CHECKS_COMPLETE"
