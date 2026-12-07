#!/usr/bin/env bash
# Offline candidate acceptance: no services, wallet, custody, RPC, installs or deploy.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" -eq 0
git diff --quiet HEAD -- || { echo DARDO_P0E_BLOCKED:tracked_changes; exit 1; }
git merge-base --is-ancestor c3c33ad8b09170ae8bac15ec6fc53b9b2b550a5c HEAD
# Next loads dotenv files itself: don't allow any real runtime config in this run.
for dir in . apps/web; do
 for file in .env .env.local .env.production .env.production.local .env.test .env.test.local; do
  if [[ -e "$dir/$file" || -L "$dir/$file" ]]; then echo "DARDO_P0E_BLOCKED:dotenv_present:$dir/$file"; exit 1; fi
 done
done
out="$(mktemp -d "${TMPDIR:-/tmp}/dardo-p0e.XXXXXXXX")"
echo "DARDO_P0E_LOG_DIR=$out"
echo "DARDO_P0E_COMMIT=$(git rev-parse HEAD)"
# No inherited DARDO / Helius / Solana / Vercel / proxy variables or NODE_OPTIONS.
clean(){ env -i HOME="$HOME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" LANG=C COREPACK_ENABLE_NETWORK=0 NEXT_TELEMETRY_DISABLED=1 CI=1 DARDO_P0E_OUTPUT="$out" PLAYWRIGHT_CHROMIUM_EXECUTABLE="${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" "$@"; }
phase=preflight
trap 'echo "DARDO_P0E_BLOCKED:$phase"' ERR
clean node -e 'if(+process.versions.node.split(".")[0]<22||+process.versions.node.split(".")[0]>=25)throw Error("Node 22–24 required");for(const m of ["@solana/web3.js","@coral-xyz/anchor","@playwright/test"])require.resolve(m);require("node:sqlite");'
clean corepack pnpm --version
phase=syntax
for file in services/market-data/source.mjs services/hybrid/multivenue-workers-devnet.mjs tests/p0e/browser.config.cjs tests/p0e/terminal.spec.cjs; do clean node --check "$file"; done
phase=focused
clean node --experimental-strip-types --test tests/fixtures/hybrid-ticket-poll.test.mjs tests/fixtures/native-series-cache.test.mjs services/market-data/history-parity.test.mjs services/market-data/receipt-prefetch.test.mjs services/hybrid/v4-recovery-cadence.test.mjs services/hybrid/worker-supervision.test.mjs 2>&1 | tee "$out/focused.log"
phase=regressions
clean node --experimental-strip-types --test tests/market-data/engine.test.mjs tests/market-data/historical-usd.test.mjs tests/hybrid/native-data-boundary.test.mjs tests/hybrid/pilot-health.test.mjs tests/hybrid/auto-terms.test.mjs tests/hybrid/keeper-journal.test.mjs services/market-data/native-pilot-refresh.test.mjs services/hybrid/oracle-delivery-recovery.test.mjs services/hybrid/oracle-devnet-sender.test.mjs services/hybrid/v4-settled-resume.test.mjs 2>&1 | tee "$out/regressions.log"
phase=typecheck
clean corepack pnpm --filter @adaptive-perps/web typecheck 2>&1 | tee "$out/typecheck.log"
phase=build
clean corepack pnpm --filter @adaptive-perps/web build 2>&1 | tee "$out/build.log"
phase=browser
clean node -e 'const fs=require("node:fs"),{chromium}=require("@playwright/test");const path=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||chromium.executablePath();if(!fs.existsSync(path))throw Error("Existing Chromium required; no browser download attempted");'
clean corepack pnpm exec playwright test --config tests/p0e/browser.config.cjs 2>&1 | tee "$out/browser.log"
echo "DARDO_P0E_OFFLINE_PASS commit=$(git rev-parse HEAD) logs=$out syntheticBrowser=true executionAuthorized=false"
