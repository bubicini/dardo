#!/usr/bin/env bash
# H4.4b: private persistent execution boundary, local transports only.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/keeper-journal.mjs
node --check services/hybrid/keeper-execution.mjs
node --test tests/hybrid/keeper-journal.test.mjs
bash scripts/hybrid-h44a-verify.sh
echo HYBRID_H44B_KEEPER_EXECUTION_LOCAL_PASS
