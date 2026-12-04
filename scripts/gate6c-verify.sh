#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
# Exact new candidate: no deployment, no keypairs.
bash scripts/gate6b2-verify.sh
node --experimental-strip-types --test tests/fixtures/{terminal-rpc,history,signing,terminal}.test.mjs tests/market-data/*.test.mjs tests/live/live.test.mjs
# Build production candidate into an isolated directory without replacing
# target/deploy/adaptive_perps.so (the deployed legacy artifact).
OUT="$PWD/.dardo-data/gate6c-production"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" -- --locked
sha256sum "$OUT/adaptive_perps.so"
if test -f target/deploy/adaptive_perps.so && printf '%s  %s\n' af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b target/deploy/adaptive_perps.so | sha256sum -c --status; then
  node --test tests/integration/gate6b.test.cjs
else
  echo GATE6B_DEPLOYED_ARTIFACT_NOT_PRESENT
fi
pnpm build:web
echo GATE6C_LOCAL_CANDIDATE_COMPLETE
