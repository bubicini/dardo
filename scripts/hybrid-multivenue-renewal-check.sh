#!/usr/bin/env bash
# Stopped-runtime inspection only (exclusive custody locks required).
# No signers, chain writes, journal changes or renewal authorization.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ "${CODESPACES:-}" == true && ( $# -eq 0 || ( $# -eq 1 && "${1:-}" == --recovery-read-only ) ) ]]
RECOVERY_ONLY="${1:-}"
test -z "${VERCEL:-}"
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
CUSTODY="$HOME/.dardo-custody"
RELEASE="$CUSTODY/hybrid-multivenue-release-v1"
ROOT="$RELEASE/runtime-v4"
for d in "$CUSTODY/hybrid-candidate-stage-v1" "$CUSTODY/hybrid-keeper-runtime-v1" "$CUSTODY/hybrid-owner-runtime-v1" "$RELEASE" "$ROOT"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
exec 9< "$CUSTODY/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$CUSTODY/hybrid-keeper-runtime-v1"; flock -n 8
exec 6< "$CUSTODY/hybrid-owner-runtime-v1"; flock -n 6
exec 7< "$RELEASE"; flock -n 7
exec 5< "$ROOT"; flock -n 5
node --experimental-strip-types "scripts/hybrid-multivenue-renewal-check.mjs" "$ROOT" "$RECOVERY_ONLY"
