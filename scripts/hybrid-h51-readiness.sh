#!/usr/bin/env bash
# H5.1: read-only deployment readiness and local pre-marker recovery.
# Never stages buffers, signs, migrates, starts/stops services or sends.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_WALLET_FIRST_PREFLIGHT DARDO_EXPECTED_INVENTORY DARDO_UPGRADE_SIGNATURE DARDO_USED_BUFFER
export DARDO_PREVIOUS_ELF="$PWD/.dardo-data/wallet-first-pilot/adaptive_perps.so"
export DARDO_CANDIDATE_ELF="$PWD/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.so"
printf '%s  %s\n' 7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234 "$DARDO_PREVIOUS_ELF" ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057 "$DARDO_CANDIDATE_ELF" 95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37 "$PWD/.dardo-data/wallet-first-fixture/adaptive_perps.json" 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348 "$PWD/.dardo-data/hybrid-h31-nonfixture/adaptive_perps.json" | sha256sum -c -
node --check services/deploy/hybrid-readiness.mjs
node --check services/deploy/hybrid-source-readiness.mjs
node --experimental-strip-types --test tests/operations/hybrid-pre-marker-rehearsal.test.cjs
echo HYBRID_H51_PRE_MARKER_RECOVERY_LOCAL_PASS
OUT=$(mktemp -d "$PWD/.dardo-data/hybrid-readiness.XXXXXXXX")
echo "Read-only reports: $OUT"
node services/deploy/hybrid-readiness.mjs "$DARDO_PREVIOUS_ELF" "$DARDO_CANDIDATE_ELF" | tee "$OUT/devnet.txt"
node --experimental-strip-types services/deploy/hybrid-source-readiness.mjs | tee "$OUT/source.txt"
echo HYBRID_H51_READ_ONLY_REVIEW_COMPLETE
echo "Diagnostic only: no deployment, funding or activation approval. Keep existing services unchanged."
