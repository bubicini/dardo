#!/usr/bin/env bash
# H4.2e: isolated browser smoke. No existing server, credentials or RPC.
set -euo pipefail
set +x
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
TMP="$(mktemp -d /tmp/dardo-h42e.XXXXXXXX)"
trap 'rm -rf -- "$TMP"' EXIT
git archive HEAD | tar -xf - -C "$TMP"
for dir in . apps/web packages/sdk; do
  if [ -d "$ROOT/$dir/node_modules" ]; then
    ln -s "$ROOT/$dir/node_modules" "$TMP/$dir/node_modules"
  fi
done
# Do not load even a tracked dotenv file in the isolated server.
for dir in "$TMP" "$TMP/apps/web"; do
  for file in .env .env.local .env.development .env.development.local; do
    if [ -e "$dir/$file" ]; then echo "H42E_BLOCKED: unexpected dotenv in archive" >&2; exit 1; fi
  done
done
mkdir -p "$TMP/apps/web/app/hybrid-browser-fixture"
cat > "$TMP/apps/web/app/hybrid-browser-fixture/page.tsx" <<'EOF'
import { LiveShell } from "../r07/live-shell";
export const dynamic = "force-dynamic";
export default function BrowserFixture() {
  return <LiveShell hybridMints={["5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2"]} />;
}
EOF
mkdir -p "$TMP/apps/web/app/hybrid-execution-fixture"
sed 's/<LiveShell hybridMints=/<LiveShell hybridExecution hybridMints=/' "$TMP/apps/web/app/hybrid-browser-fixture/page.tsx" > "$TMP/apps/web/app/hybrid-execution-fixture/page.tsx"
node tests/hybrid/h42e-browser.mjs "$TMP"
echo HYBRID_H42E_R07_BROWSER_FIXTURE_PASS
