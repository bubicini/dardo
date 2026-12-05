#!/usr/bin/env bash
# H5.2c: integrated scoped runtime plus isolated browser fixture.
# No credentials, external RPC, actual sends, rebuild or service changes.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/runtime.mjs
node --check services/hybrid/owner-submission.mjs
node --check services/hybrid/private-host.mjs
node --test tests/hybrid/private-wallet-auth.test.mjs tests/hybrid/owner-execution-client.test.mjs
pnpm --filter @adaptive-perps/web typecheck
bash scripts/hybrid-h44a-verify.sh
bash scripts/hybrid-h42e-verify.sh
echo HYBRID_H52C_PRIVATE_EXECUTION_RUNTIME_LOCAL_PASS
