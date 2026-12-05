#!/usr/bin/env bash
# Local candidate checks only. Reuse the installed Dardo compiler.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
if ! command -v cargo >/dev/null; then
  echo DARDO_RISK_V2_TOOLCHAIN_NOT_FOUND >&2
  exit 1
fi
cargo --version
rustc --version
cargo test --locked -p adaptive-perps --lib --features hybrid-risk-v2-candidate v2_
echo DARDO_RISK_V2_RUST_PASS
