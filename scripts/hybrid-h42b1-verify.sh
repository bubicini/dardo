#!/usr/bin/env bash
# H4.2b1 HTTP and terminal review controller; no RPC or SBF rebuild.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
node --check services/hybrid/private-http.mjs
node --check apps/web/app/r07/hybrid-review-client.mjs
node --test tests/hybrid/private-review.test.mjs
echo HYBRID_H42B1_PRIVATE_REVIEW_LOCAL_PASS
