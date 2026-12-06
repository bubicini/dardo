#!/usr/bin/env bash
# Stopped Codespace only. No chain calls, key display, or worker launch.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ $# -eq 0 && "${CODESPACES:-}" == true && -t 0 ]]
command -v age >/dev/null || { echo "age unavailable; do not make an unencrypted backup." >&2; exit 2; }
CUSTODY="$HOME/.dardo-custody"
KEEPER="$CUSTODY/hybrid-keeper-runtime-v1"
RELEASE="$CUSTODY/hybrid-multivenue-release-v1"
ROOT="$RELEASE/runtime-v4"
BUDGET="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
for d in "$CUSTODY" "$CUSTODY/hybrid-candidate-stage-v1" "$KEEPER" "$CUSTODY/hybrid-owner-runtime-v1" "$RELEASE" "$ROOT"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
test -f "$BUDGET" && test ! -L "$BUDGET"
exec 9< "$CUSTODY/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$KEEPER"; flock -n 8
exec 6< "$CUSTODY/hybrid-owner-runtime-v1"; flock -n 6
exec 7< "$RELEASE"; flock -n 7
exec 5< "$ROOT"; flock -n 5
test ! -L "$KEEPER/review-market-worker.lock"
exec 4>>"$KEEPER/review-market-worker.lock"; flock -n 4
test ! -L .dardo-data
mkdir -p .dardo-data
name="dardo-recovery-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"
git check-ignore -q ".dardo-data/$name"
test ! -e ".dardo-data/$name"
scratch="$(mktemp -d)"
partial="$(mktemp ".dardo-data/.backup-XXXXXXXX")"
cleanup(){ rm -f -- "$partial"; rm -rf -- "$scratch"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# SQLite online backup captures a consistent database, including committed WAL
# data, without copying the source DB while another reader may be present.
node --input-type=module - "$BUDGET" "$scratch/helius.sqlite" <<'NODE'
import {DatabaseSync,backup} from "node:sqlite";
const [source,destination]=process.argv.slice(2);
const db=new DatabaseSync(source,{readOnly:true});
try{await backup(db,destination);}finally{db.close();}
NODE
printf 'Choose a strong backup passphrase in the age prompt. Save it privately, never paste it into chat.\n'
tar -czf - -C "$HOME" .dardo-custody -C "$scratch" helius.sqlite | age -p > "$partial"
test -s "$partial"
chmod 600 "$partial"
mv -- "$partial" ".dardo-data/$name"
printf 'DARDO_V4_ENCRYPTED_BACKUP path=%s bytes=%s\n' "$PWD/.dardo-data/$name" "$(stat -c '%s' ".dardo-data/$name")"
sha256sum ".dardo-data/$name"
printf 'Download ONLY the encrypted .age file. Verify local copy and decryption before relying on it.\n'
