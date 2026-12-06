#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --test tests/hybrid/multivenue-terminal.test.mjs
pnpm --filter @adaptive-perps/web typecheck
pnpm --filter @adaptive-perps/web build
echo DARDO_MULTIVENUE_TERMINAL_PASS
