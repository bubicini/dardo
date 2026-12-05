#!/usr/bin/env bash
# H4.4a: exact H3.1 artifacts, measured CU, signed keeper simulation and
# settlement only in LiteSVM. No RPC credentials, live service or deployment.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/keeper.mjs
bash scripts/hybrid-h43a-verify.sh
echo HYBRID_H44A_KEEPER_LOCAL_PASS
