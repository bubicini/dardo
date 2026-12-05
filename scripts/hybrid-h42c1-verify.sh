#!/usr/bin/env bash
# H4.2c1: cryptographic wallet authentication and sign-only host/adapter.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/private-host.mjs
node --check apps/web/app/r07/hybrid-wallet-adapter.mjs
node --test tests/hybrid/private-wallet-auth.test.mjs
echo HYBRID_H42C1_WALLET_AUTH_LOCAL_PASS
