#!/usr/bin/env bash
# Staging only. Never starts services, writes live custody, or connects to RPC.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $(uname -s) == Darwin && $# -eq 2 && -t 0 ]]
archive="$1" expected="$2"
[[ "$expected" =~ ^[a-f0-9]{64}$ && -f "$archive" && ! -L "$archive" ]]
actual="$(shasum -a 256 "$archive" | awk '{print $1}')"
[[ "$actual" == "$expected" ]] || { echo 'Backup hash mismatch'; exit 1; }
command -v python3 >/dev/null
command -v node >/dev/null
age_bin="$HOME/.local/bin/age"
[[ -x "$age_bin" ]] || age_bin="$(command -v age)"
base="$HOME/.dardo-v4-migration"
[[ ! -L "$base" ]]
mkdir -p -m 700 "$base"
[[ $(stat -f '%Lp:%u' "$base") == "700:$(id -u)" ]]
stage="$(mktemp -d "$base/stage.XXXXXXXX")"
chmod 700 "$stage"
cleanup(){ rm -rf -- "$stage"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$age_bin" -d "$archive" | python3 scripts/hybrid-v4-mac-stage.py "$stage"
node scripts/hybrid-v4-mac-audit.mjs "$stage"
trap - EXIT INT TERM
printf 'DARDO_V4_MAC_STAGED path=%s sha256=%s executionAuthorized=false\n' "$stage" "$actual"
