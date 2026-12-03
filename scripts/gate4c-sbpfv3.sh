#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
case "${1:-}:${2:-}:$#" in
  status::1) ;;
  rotate:--confirm:2|resume:--confirm:2|smoke:--confirm:2)
    exec 9<"$HOME/.dardo-custody"
    flock --exclusive --nonblock --conflict-exit-code 75 9 || {
      result=$?
      if [[ "$result" == 75 ]]; then echo "Another Gate 4C operation holds the custody lock." >&2; fi
      exit "$result"
    }
    export DARDO_DEPLOY_LOCK=1
    ;;
  *) echo "Use status or pass --confirm to exactly one of rotate, resume, or smoke." >&2; exit 2 ;;
esac
if [[ "${1:-}" == resume ]]; then
  tool_dir="${DARDO_SBPFV3_TOOLS:-$HOME/.dardo-toolchain-sbpfv3}"
  pinned_solana="$tool_dir/solana-release/bin/solana"
  if [[ ! -x "$pinned_solana" || "$("$pinned_solana" --version)" != "solana-cli 4.5.0-rc.1 "* ]]; then
    echo "The pinned candidate CLI from the SBPFv3 preflight is required." >&2
    exit 1
  fi
  export PATH="$tool_dir/solana-release/bin:$PATH"
fi
exec node services/deploy/sbpfv3-cli.mjs "$@"
