#!/usr/bin/env bash
# Start Alpha locally; optional private database credential in process environment only.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export SUPABASE_URL="https://viaxbcnxzqdkycjdiqud.supabase.co"
if [[ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  printf 'Supabase legacy service_role key (hidden; Enter to skip waitlist testing): ' >&2
  IFS= read -r -s SUPABASE_SERVICE_ROLE_KEY || true
  printf '\n' >&2
fi
if [[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  export SUPABASE_SERVICE_ROLE_KEY
  node -e 'const k=process.env.SUPABASE_SERVICE_ROLE_KEY;try{const p=JSON.parse(Buffer.from(k.split(".")[1],"base64url"));if(p.role!=="service_role"||p.ref!=="viaxbcnxzqdkycjdiqud")throw Error()}catch{console.error("Invalid legacy service_role key for dardo-alpha; aborting without printing it.");process.exit(1)}'
else
  unset SUPABASE_SERVICE_ROLE_KEY
  printf 'Visual preview only; real waitlist requires the server key.\n'
fi
exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3100
