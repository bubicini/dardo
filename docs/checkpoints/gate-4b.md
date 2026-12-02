# Gate 4B — Dardo live integration

**PASS local.** `pnpm verify` includes nine operational tests and the
LiteSVM and Agave path from a deterministic PumpSwap wire snapshot through
the actual signed Dardo `updatePrice` instruction. Existing keeper, custody,
session and UI regressions also run. These tests use local signers and carry
no user credentials.

The public Mainnet probe read canonical pool
`GseMAnNDvntR5uFePZ51yZBXzNSn7GdFPkfHwfr6d77J` at confirmed slot
`476705492`. The adapter computed mark `181681062323` at scale 1e18 and
depth `297051809` lamports. This sample falls below the initial depth
floor. It confirms the account layout and reserve decoding. Selection of a
pool that passes the depth floor and migration check remains open.

**Gate 4A user evidence.** The owner confirmed the original Program keypair
and encrypted device backup, Codespaces operational custody, 3 SOL in the
Devnet deployer, roughly 17 SOL in the Devnet reserve, and all four
authenticated Helius routes. These checks were not repeated in Codex Cloud.
Additional cost was $0 USD per the owner.

Run the read-only authenticated check in Codespaces as documented in
[Gate 4 operations](../GATE4_OPERATIONS.md). Gate 4C awaits approval and
covers deployment, registration and Devnet smoke.
