#!/usr/bin/env bash
# Private observation-only market expansion. Never enables the new contract ABI.
source "$(dirname "${BASH_SOURCE[0]}")/gate6f-pilot-env.sh"
export DARDO_PARTIAL_RECEIPT_CHART=1
export DARDO_MARKET_DATA_PORT=3180
export DARDO_CATALOG_MINTS="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM,4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump,7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump"
# Only TROLL is presently registered/accepted. Add execution mints after actual activation.
unset DARDO_EXECUTION_MINTS DARDO_DEVNET_TCG_PILOT DARDO_WALLET_CLOSE_CANDIDATE
