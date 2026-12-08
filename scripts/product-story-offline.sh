#!/usr/bin/env bash
# Offline product story review. No wallet, signer, Helius, installs or deploy.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
mode="${1:-}"
[[ "$#" -eq 1 && ( "$mode" == alpha || "$mode" == beta ) ]]
git diff --quiet HEAD -- || { echo DARDO_STORY_BLOCKED:tracked_changes; exit 1; }
for dir in . apps/web; do
 for file in .env .env.local .env.production .env.production.local .env.test .env.test.local; do
  if [[ -e "$dir/$file" || -L "$dir/$file" ]]; then echo "DARDO_STORY_BLOCKED:dotenv_present:$dir/$file"; exit 1; fi
 done
done
out="$(mktemp -d "${TMPDIR:-/tmp}/dardo-story.XXXXXXXX")"
echo "DARDO_STORY_MODE=$mode COMMIT=$(git rev-parse HEAD) LOGS=$out"
clean(){ env -i HOME="$HOME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" LANG=C COREPACK_ENABLE_NETWORK=0 NEXT_TELEMETRY_DISABLED=1 CI=1 DARDO_STORY_VARIANT="$mode" DARDO_STORY_OUTPUT="$out" PLAYWRIGHT_CHROMIUM_EXECUTABLE="${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" "$@"; }
phase=preflight
trap 'echo "DARDO_STORY_BLOCKED:$mode:$phase"' ERR
clean node -e 'if(+process.versions.node.split(".")[0]<22||+process.versions.node.split(".")[0]>=25)throw Error("Node 22–24 required");require.resolve("@playwright/test");'
if [[ "$mode" == alpha ]]; then
 phase=alpha_tests
 clean node --experimental-strip-types --test tests/fixtures/hackathon-alpha.test.mjs tests/fixtures/alpha-product-story.test.mjs tests/fixtures/alpha-r14.test.mjs tests/fixtures/alpha-r19.test.mjs tests/fixtures/alpha-waitlist-key.test.mjs tests/fixtures/submission-evidence.test.mjs tests/fixtures/alpha-position-groups.test.mjs 2>&1 | tee "$out/alpha-tests.log"
 phase=typecheck
 clean corepack pnpm --filter @adaptive-perps/web typecheck 2>&1 | tee "$out/typecheck.log"
 phase=build
 clean corepack pnpm --filter @adaptive-perps/web build 2>&1 | tee "$out/build.log"
else
 phase=beta_regression
 clean bash scripts/beta-p0e-offline.sh 2>&1 | tee "$out/beta.log"
fi
phase=browser
clean corepack pnpm exec playwright test --config tests/product-story/browser.config.cjs 2>&1 | tee "$out/story-browser.log"
echo "DARDO_PRODUCT_STORY_PASS variant=$mode commit=$(git rev-parse HEAD) logs=$out syntheticBrowser=true executionAuthorized=false"
