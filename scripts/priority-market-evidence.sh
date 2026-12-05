#!/usr/bin/env bash
# Read-only next phase. Reuse completed mode evidence; no service restarts.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source scripts/gate6f-pilot-env.sh
node --test tests/live/live.test.mjs tests/live/meteora-observation.test.mjs
# Do not scan migration history again. Print the most recent completed mode
# report, if present; otherwise collect the bounded current pool snapshot.
latest="$(find .dardo-data -maxdepth 2 -path '*/pump-mode-review-*/summary.json' -type f -printf '%T@ %p\n' | sort -nr | sed -n '1s/^[^ ]* //p')"
if [[ -n "$latest" ]]; then
  echo "PUMP_MODE_CACHED_EVIDENCE $latest"
  cat "$latest"
else
  node services/market-data/pump-mode-review.mjs
fi
node services/market-data/stonk-dlmm-review.mjs
