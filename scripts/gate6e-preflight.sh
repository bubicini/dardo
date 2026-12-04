#!/usr/bin/env bash
# Exact release preparation. No deployment or key access here.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
export NODE_USE_ENV_PROXY=1
export DARDO_PREVIOUS_ELF="$PWD/target/deploy/adaptive_perps.so"
export DARDO_CANDIDATE_ELF="$PWD/.dardo-data/gate6c-production/adaptive_perps.so"
printf '%s  %s\n' af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b "$DARDO_PREVIOUS_ELF" | sha256sum -c
printf '%s  %s\n' 6e08c1becf32f6ba4668ac78f9ee2e859ed3ac9af162465824901899ac455e80 "$DARDO_CANDIDATE_ELF" | sha256sum -c
node --test tests/operations/gate6e-rehearsal.test.cjs
printf '%s\n' 6e08c1becf32f6ba4668ac78f9ee2e859ed3ac9af162465824901899ac455e80 > .dardo-data/gate6e-rehearsal-pass.sha256
node services/deploy/gate6e-preflight.mjs "$DARDO_PREVIOUS_ELF" "$DARDO_CANDIDATE_ELF" previous
echo GATE6E_UPGRADE_PREFLIGHT_COMPLETE
if node services/market-data/devnet-shortlist.mjs; then
  echo GATE6E_SOURCE_SCREEN_COMPLETE
else
  echo GATE6E_SOURCE_SCREEN_BLOCKED
fi
