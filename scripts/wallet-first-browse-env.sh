#!/usr/bin/env bash
# Private observation-only market expansion. Never enables the new contract ABI.
source "$(dirname "${BASH_SOURCE[0]}")/gate6f-pilot-env.sh"
export DARDO_PARTIAL_RECEIPT_CHART=1
export DARDO_MARKET_DATA_PORT=3180
export DARDO_CATALOG_MINTS="F5tfztTnE4sYsMhZT5KrFpWvHmYSfJZoRjCuxKPbpump,8oosbx7jJrZxm5m4ThKhBpvwwG4QpoAe6i4GiG19pump,DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump"
# Only TROLL is presently registered/accepted. Add execution mints after actual activation.
unset DARDO_EXECUTION_MINTS DARDO_DEVNET_TCG_PILOT DARDO_WALLET_CLOSE_CANDIDATE
