#!/usr/bin/env bash
# H4.3a: signed owner lifecycle simulation, exact accepted nonfixture ELF.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
OUT="$PWD/.dardo-data/hybrid-h31-nonfixture"
export DARDO_HYBRID_IDL="$OUT/adaptive_perps.json" DARDO_HYBRID_ELF="$OUT/adaptive_perps.so"
printf '%s  %s\n' ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057 "$DARDO_HYBRID_ELF" 7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348 "$DARDO_HYBRID_IDL" | sha256sum -c -
node --check services/hybrid/admission.mjs
node --check services/hybrid/review-gateway.mjs
node --experimental-strip-types --test tests/integration/hybrid-review.test.cjs
echo HYBRID_H43A_OWNER_LIFECYCLE_LOCAL_PASS
