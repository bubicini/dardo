# Dardo

Experimental bounded-payoff perpetual markets for Solana. V2 uses isolated
native SOL vaults and reserves each position's maximum profit at entry.

The local trading vertical is verified on LiteSVM and Agave. It supports
isolated SOL vaults, LP shares, long and short positions and atomic settlement
using authenticated deterministic fixture prices. The local UI reads
confirmed balances from Agave.

Run `pnpm verify` for both SBF builds and the complete local test suite.
The fixture artifact is built separately with `pnpm build:fixture`.
Start with [toolchain setup](docs/TOOLCHAIN.md).
Development evidence and the active gate are tracked in [STATUS.md](STATUS.md).
