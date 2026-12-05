#!/usr/bin/env bash
# H4.2d: only new manifest/runtime syntax and web integration typecheck.
# No server start, RPC request, SBF rebuild, deployment or live mutation.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/manifest.mjs
node --check services/hybrid/runtime.mjs
node --experimental-strip-types --test tests/hybrid/h42d-manifest.test.mjs
pnpm --filter @adaptive-perps/web typecheck
echo HYBRID_H42D_R07_INTEGRATION_TYPECHECK_PASS
