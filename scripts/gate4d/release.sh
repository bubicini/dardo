#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
case "${1:-}:${2:-}:$#" in
  status::1) ;;
  upgrade:--confirm:2|smoke:--confirm:2|exit:--confirm:2|drain:--confirm:2|restore:--confirm:2)
    exec 9<"$HOME/.dardo-custody"
    flock -n 9
    export DARDO_DEPLOY_LOCK=1
    ;;
  *) echo 'Use status, or an explicit authorized upgrade/smoke/exit/drain/restore --confirm.' >&2; exit 2 ;;
esac
exec node scripts/gate4d/release.mjs "$@"
