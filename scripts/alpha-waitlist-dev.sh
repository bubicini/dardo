#!/usr/bin/env bash
# Start Alpha locally; optional private database credential in process environment only.
set -euo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
export SUPABASE_URL="https://viaxbcnxzqdkycjdiqud.supabase.co"
keychain_service="com.dardo.alpha.supabase.viaxbcnxzqdkycjdiqud"
keychain_account="dardo-alpha"
remember=0
if [[ "$(uname -s)" == Darwin && -x /usr/bin/security ]]; then keychain=1; else keychain=0; fi
case "${1:-}" in
  --forget-key) if [[ "$keychain" == 1 ]]; then /usr/bin/security delete-generic-password -a "$keychain_account" -s "$keychain_service" >/dev/null 2>&1 || true; fi; unset SUPABASE_SECRET_KEY;;
  --visual-only) unset SUPABASE_SECRET_KEY; exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3100;;
  "") ;;
  *) printf "Usage: bash scripts/alpha-waitlist-dev.sh [--forget-key|--visual-only]\n" >&2; exit 2;;
esac
if [[ -z "${SUPABASE_SECRET_KEY:-}" && "$keychain" == 1 && "${1:-}" != --forget-key ]]; then
  SUPABASE_SECRET_KEY=$(/usr/bin/security find-generic-password -a "$keychain_account" -s "$keychain_service" -w 2>/dev/null) || SUPABASE_SECRET_KEY=""
fi
if [[ -z "${SUPABASE_SECRET_KEY:-}" ]]; then
  printf 'Supabase Secret key (sb_secret_..., hidden; Enter to skip waitlist): ' >&2
  IFS= read -r -s SUPABASE_SECRET_KEY || true
  printf '\n' >&2
  if [[ "$keychain" == 1 && -n "${SUPABASE_SECRET_KEY:-}" ]]; then remember=1; fi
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
        console.error("Supabase key check failed (HTTP "+response.status+"). Verify the Secret key belongs to dardo-alpha. For a rotated saved key, rerun with --forget-key.");
        process.exit(1);
      }
      console.log("Supabase Secret key accepted by the Data API.");
    }catch{
      console.error("Could not reach Supabase to verify the key. Check connectivity or rerun and press Enter for visual-only preview.");
      process.exit(1);
    }
  '
  if [[ "$remember" == 1 ]]; then
    # Feed only validated opaque tokens through stdin; never use secret argv or logs.
    if printf 'add-generic-password -U -a %s -s %s -w %s\n' "$keychain_account" "$keychain_service" "$SUPABASE_SECRET_KEY" | /usr/bin/security -i >/dev/null 2>&1; then
      saved=$(/usr/bin/security find-generic-password -a "$keychain_account" -s "$keychain_service" -w 2>/dev/null) || saved=""
      if [[ "$saved" == "$SUPABASE_SECRET_KEY" ]]; then printf 'Supabase key saved in macOS Keychain.\n'; else printf 'Keychain could not retain key; current session only.\n' >&2; fi
      unset saved
    else printf 'Keychain unavailable; current session only.\n' >&2; fi
  fi
else
  unset SUPABASE_SECRET_KEY
  printf 'Visual preview only; real waitlist requires the server key.\n'
fi
exec corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1 --port 3100
