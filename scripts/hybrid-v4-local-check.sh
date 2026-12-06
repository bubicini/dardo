#!/usr/bin/env bash
# Offline fixture gate on Mac/Linux. No custody, RPC, signers or live worker.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in ""|--web) ;; *) echo "Usage: bash scripts/hybrid-v4-local-check.sh [--web]" >&2; exit 2;; esac
[[ $# -le 1 ]]
if [[ "${CODESPACES:-}" == true ]]; then echo "Run this gate on your local computer, not paid Codespaces." >&2; exit 2; fi
node -e 'const v=process.versions.node.split(".").map(Number); if(v[0]<22||v[0]>=25|| (v[0]===22&&v[1]<13)) throw Error("Node 22.13+ (or supported 23/24) required"); const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(":memory:"); d.close();'
printf 'DARDO_LOCAL_CHECK commit=%s node=%s\n' "$(git rev-parse HEAD)" "$(node --version)"
# These focused tests use mock HTTP/wallets and in-memory SQLite. Strip
# inherited RPC and deployment environment variables from child processes.
local_node(){ env -i PATH="$PATH" HOME="$HOME" node "$@"; }
for file in services/hybrid/private-http.mjs services/hybrid/private-host.mjs services/hybrid/runtime.mjs services/hybrid/review-gateway.mjs services/hybrid/owner-submission.mjs services/hybrid/clock-batch.mjs services/hybrid/multivenue-oracle.mjs services/hybrid/multivenue-workers-devnet.mjs services/hybrid/multivenue-operational-renew.mjs services/live/runtime.mjs services/market-data/governor.mjs services/market-data/worker.mjs services/market-data/source.mjs apps/web/app/r07/hybrid-review-client.mjs apps/web/app/r07/hybrid-wallet-adapter.mjs; do
 local_node --check "$file"
done
for file in scripts/hybrid-multivenue-private-terminal.sh scripts/hybrid-multivenue-renewal-check.sh scripts/hybrid-multivenue-market-data.sh; do bash -n "$file"; done
local_node --test tests/fixtures/hybrid-v4-submit-outcome.test.mjs tests/fixtures/hybrid-session-resume.test.mjs tests/fixtures/hybrid-v4-rpc-priority.test.mjs tests/fixtures/hybrid-clock-batch.test.mjs
if [[ "${1:-}" == --web ]]; then
 command -v corepack >/dev/null || { echo "Corepack unavailable; install/enable it for Node 22 first." >&2; exit 2; }
 env -i PATH="$PATH" HOME="$HOME" corepack pnpm --filter @adaptive-perps/web typecheck
fi
echo "DARDO_LOCAL_CHECK_PASS (offline only; no live execution acceptance)"
