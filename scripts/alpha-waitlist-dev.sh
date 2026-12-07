#!/usr/bin/env bash
# Start Alpha locally; optional private database credential in process environment only.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export SUPABASE_URL="https://viaxbcnxzqdkycjdiqud.supabase.co"
if [[ -z "${SUPABASE_SECRET_KEY:-}" ]]; then
  printf 'Supabase Secret key (sb_secret_..., hidden; Enter to skip waitlist): ' >&2
  IFS= read -r -s SUPABASE_SECRET_KEY || true
  printf '\n' >&2
fi
if [[ -n "${SUPABASE_SECRET_KEY:-}" ]]; then
  export SUPABASE_SECRET_KEY
  # Opaque keys are not JWTs. Validate format locally; Supabase validates project
  # ownership and permissions via a single read-only Data API request.
  node --input-type=module -e '
    const key=process.env.SUPABASE_SECRET_KEY;
    if(!/^sb_secret_[A-Za-z0-9_-]+$/.test(key)){
      console.error("Use the modern Secret key (sb_secret_...), not a publishable or legacy key.");
      process.exit(1);
    }
    try{
      const response=await fetch(process.env.SUPABASE_URL+"/rest/v1/",{
        headers:{apikey:key},redirect:"error",signal:AbortSignal.timeout(8000)
      });
      await response.body?.cancel();
      if(!response.ok){
        console.error("Supabase key check failed (HTTP "+response.status+"). Verify the Secret key belongs to dardo-alpha.");
        process.exit(1);
      }
      console.log("Supabase Secret key accepted by the Data API.");
    }catch{
      console.error("Could not reach Supabase to verify the key. Check connectivity or rerun and press Enter for visual-only preview.");
      process.exit(1);
    }
  '
else
  unset SUPABASE_SECRET_KEY
  printf 'Visual preview only; real waitlist requires the server key.\n'
fi
exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3100
