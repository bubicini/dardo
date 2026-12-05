#!/usr/bin/env bash
# H5.3f1: read-only preflight or separately approved keeper operation.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" = 1
if [[ "$1" == --status ]]; then
 # Local, read-only. Never print process arguments or environment secrets.
 RUN="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
 test -d "$RUN" && test ! -L "$RUN"
 test "$(stat -c '%a:%u' "$RUN")" = "700:$(id -u)"
 LOCK=free
 if flock -n "$RUN" true; then :; else
  rc=$?; if [[ "$rc" == 1 ]]; then LOCK=held; else LOCK=unknown; fi
 fi
 printf 'KEEPER_LOCK=%s\n' "$LOCK"
 # Inspect only known worker command lines; emit PID, state and elapsed time.
 ps -eo pid=,stat=,etime=,args= | awk '$4 ~ /(^|\/)node$/ && $5 == "--experimental-strip-types" && $6 == "services/hybrid/keeper-devnet.mjs" {print "KEEPER_PROCESS pid=" $1 " state=" $2 " elapsed=" $3 " mode=" ($7=="run"?"run":($7=="reconcile"?"reconcile":"other"))}'
 if [[ -z "$(git status --porcelain)" ]]; then echo WORKTREE=clean; else echo WORKTREE=dirty; fi
 if [[ -f "${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}" ]]; then echo SHARED_BUDGET_DB=present; else echo SHARED_BUDGET_DB=missing; fi
 if [[ -n "${HELIUS_API_KEY:-}" ]]; then echo HELIUS_CONFIGURATION=present; else echo HELIUS_CONFIGURATION=missing; fi
 exit 0
fi
case "$1" in
 --preflight) MODE=preflight ;;
 --run-devnet) MODE=run ;;
 --reconcile) MODE=reconcile ;;
 *) exit 2 ;;
esac
test -z "$(git status --porcelain)" || { echo "H53F1_KEEPER_START_BLOCKED: dirty worktree" >&2; exit 1; }
export NODE_USE_ENV_PROXY=1
export DARDO_HELIUS_BUDGET_DB="${DARDO_HELIUS_BUDGET_DB:-$PWD/.dardo-data/helius.sqlite}"
test -f "$DARDO_HELIUS_BUDGET_DB" || { echo "H53F1_KEEPER_START_BLOCKED: missing shared budget database" >&2; exit 1; }
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
unset DARDO_UPGRADE_RPC DARDO_PRIVATE_HYBRID DARDO_HYBRID_EXECUTION DARDO_WALLET_CLOSE_CANDIDATE
if [[ "$MODE" != preflight ]]; then
 RUN="$HOME/.dardo-custody/hybrid-keeper-runtime-v1"
 test -d "$RUN" && test ! -L "$RUN"
 test "$(stat -c '%a:%u' "$RUN")" = "700:$(id -u)"
 exec 9< "$RUN"
 flock -n 9 || { echo "H53F1_KEEPER_START_BLOCKED: keeper custody lock unavailable" >&2; exit 1; }
fi
node --check services/hybrid/keeper-devnet.mjs
node --check services/hybrid/keeper-devnet-transport.mjs
node --check services/hybrid/keeper-transient.mjs
if [[ "$MODE" == run ]]; then node --test tests/hybrid/keeper-transient.test.mjs; fi
if [[ "$MODE" == preflight ]]; then
 node --test tests/hybrid/keeper-devnet-transport.test.mjs
fi
printf 'H53F1_KEEPER_START mode=%s\n' "$MODE"
node --experimental-strip-types services/hybrid/keeper-devnet.mjs "$MODE"
