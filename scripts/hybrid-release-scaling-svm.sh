#!/usr/bin/env bash
# Focused release-scaling delta only. No actual keys, RPC or deployment.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
export CARGO_NET_OFFLINE=true
# The fresh worktree intentionally shares only already-installed JS dependencies.
# NODE_PATH allows CJS resolution without installing or modifying the active tree.
if [[ -d /workspaces/dardo-gate5e/node_modules ]]; then
  export NODE_PATH="/workspaces/dardo-gate5e/node_modules${NODE_PATH:+:$NODE_PATH}"
fi
node -e 'for (const name of ["@coral-xyz/anchor","@solana/web3.js","@solana/kit","litesvm"]) require.resolve(name)'
[[ $# -eq 0 ]]
OUT="$PWD/.dardo-data/hybrid-release-scaling"
cargo-build-sbf --version | grep -Fx 'cargo-build-sbf 4.3.0'
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features hybrid-release-scaling-candidate -- --locked
anchor idl build -p adaptive_perps -o "$OUT/adaptive_perps.json" -t "$OUT/adaptive_perps.ts" -- --locked
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
node --test tests/integration/hybrid-release-scaling.test.cjs
sha256sum "$DARDO_HYBRID_ELF" "$DARDO_HYBRID_IDL"
echo DARDO_RELEASE_SCALING_SVM_PASS
