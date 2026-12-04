#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
# Exact new candidate: no deployment, no keypairs.
bash scripts/gate6b2-verify.sh
node --experimental-strip-types --test tests/fixtures/{terminal-rpc,history,signing,terminal}.test.mjs tests/market-data/*.test.mjs tests/live/live.test.mjs
echo GATE6C_LOCAL_CANDIDATE_COMPLETE
