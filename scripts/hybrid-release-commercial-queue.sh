#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
node --test tests/hybrid/release-commercial-queue.test.mjs
if [[ $# -eq 2 ]]; then
  COMMERCIAL="$1"
  EVIDENCE="$2"
elif [[ $# -eq 0 ]]; then
  EVIDENCE="$PWD/.dardo-data/release-reserve-evidence-7g4vHo/summary.json"
  COMMERCIAL=""
  for root in "$PWD" /workspaces/dardo-gate5e /workspaces/dardo; do
    candidate="$root/.dardo-data/commercial-shortlist-tnTAAA/commercial.json"
    if [[ -f "$candidate" ]]; then COMMERCIAL="$candidate"; break; fi
  done
  if [[ -z "$COMMERCIAL" ]]; then
    echo DARDO_RELEASE_COMMERCIAL_QUEUE_LOCAL_REPORT_MISSING
    exit 1
  fi
else
  echo "Usage: $0 [commercial.json reserve-summary.json]" >&2
  exit 2
fi
node services/market-data/release-commercial-queue-report.mjs "$COMMERCIAL" "$EVIDENCE"
echo DARDO_RELEASE_COMMERCIAL_QUEUE_COMPLETE
