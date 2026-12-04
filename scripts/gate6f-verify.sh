#!/usr/bin/env bash
# Build only the opt-in Devnet demonstration. Existing production ELF stays unchanged.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.cargo/bin:$HOME/.dardo-toolchain-sbpfv3/bin:$HOME/.dardo-toolchain-sbpfv3/solana-release/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.89.0
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
export DARDO_PILOT_IDL="$PWD/.dardo-data/profit-review-v2/adaptive_perps.json"
export DARDO_PILOT_ELF="$PWD/.dardo-data/gate6c-production/adaptive_perps.so"
printf '%s  %s\n' 6e08c1becf32f6ba4668ac78f9ee2e859ed3ac9af162465824901899ac455e80 "$DARDO_PILOT_ELF" | sha256sum -c
DARDO_PILOT_EXPECT=0 node --experimental-strip-types --test tests/integration/devnet-100x-pilot.test.cjs
OUT="$PWD/.dardo-data/gate6f-devnet-pilot"
mkdir -p "$OUT"
cargo-build-sbf --arch v3 --tools-version v1.57 --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml --sbf-out-dir "$OUT" --features devnet-troll-pilot -- --locked
export DARDO_PILOT_ELF="$OUT/adaptive_perps.so"
DARDO_PILOT_EXPECT=1 node --experimental-strip-types --test tests/integration/devnet-100x-pilot.test.cjs
pnpm --filter @adaptive-perps/web typecheck
node --experimental-strip-types --test tests/fixtures/profit-review.test.mjs tests/fixtures/terminal-rpc.test.mjs
sha256sum "$DARDO_PILOT_ELF"
wc -c "$DARDO_PILOT_ELF"
echo GATE6F_DEVNET_PILOT_LOCAL_PASS
export DARDO_PILOT_ELF_SHA=$(sha256sum "$DARDO_PILOT_ELF" | awk '{print $1}')
export DARDO_PREVIOUS_ELF="$PWD/target/deploy/adaptive_perps.so"
export DARDO_CANDIDATE_ELF="$DARDO_PILOT_ELF"
node --test tests/operations/gate6f-rehearsal.test.cjs
node services/deploy/gate6f-preflight.mjs "$DARDO_PREVIOUS_ELF" "$DARDO_CANDIDATE_ELF" previous
echo GATE6F_UPGRADE_PREFLIGHT_COMPLETE
node services/market-data/troll-pilot-source.mjs
echo GATE6F_STRICT_SOURCE_PREFLIGHT_COMPLETE
test -z "$(git status --porcelain)"
jq -n --arg commit "$(git rev-parse HEAD)" --arg sha256 "$DARDO_PILOT_ELF_SHA" \
  --arg idlSha "$(sha256sum "$DARDO_PILOT_IDL" | awk '{print $1}')" \
  '{commit:$commit,sha256:$sha256,idlSha:$idlSha,localAcceptance:"GATE6F_DEVNET_PILOT_LOCAL_PASS",sourcePreflight:"TROLL_STRICT_SOURCE_PASS"}' > "$OUT/review.json"
echo GATE6F_READY_FOR_OWNER_UPGRADE
