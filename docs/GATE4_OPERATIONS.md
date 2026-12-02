# Dardo Gate 4 operations

## Codespaces

Open `bubicini/dardo` on `main`, use Node.js 24 and run:

```bash
git pull --ff-only
bash scripts/codespaces-live-setup.sh
node services/live/cli.mjs check
```

The final command reads `HELIUS_API_KEY` from Codespaces Secrets and checks
the full genesis hash and an authenticated WSS subscription for each network.
Its output contains no credential, URL query or signing key. It performs no
writes. The two endpoints are `mainnet.helius-rpc.com` and
`devnet.helius-rpc.com` over HTTPS and WSS. No OrbitFlare account is needed.
The SSH and Devnet custody steps reported by the owner remain in Codespaces.

## Read-only discovery

`node services/live/cli.mjs discover MINT MIGRATE_SIGNATURE` reads and
validates a proposed source. The signature is optional when the creation
transaction falls within the bounded three-page lookup. Supply the confirmed
Pump migration signature for older active pools. A discovery pass is an
initial structural, age and depth screen. Activation also requires the
authenticated runtime feed and projected on-chain risk checks.

The adapter derives the Pump migration authority, canonical index-zero
PumpSwap pool and both ATAs. It requires a successful top-level migration
that created the canonical pool. It validates the account owner, discriminator,
mint decimals, initialized legacy SPL Token accounts, vault ownership, native
SOL backing and enabled pool configuration in one confirmed account snapshot.
Token-2022, boost and special fee modes are outside the supported subset.
Unknown nonzero layout extensions fail closed.

Spot uses the signed effective quote reserve from the pinned upstream layout.
Depth is 49 bps of the lesser of effective quote reserve and physical quote
net of accrued fees. This floors both fee-free one-percent constant-product
moves and avoids counting accrued fees or artificial inventory as executable
depth. Volatility is the rounded-up consecutive observed deviation. The
on-chain ring independently measures volatility over its window. The source
creation time comes from the verified transaction, and observation time comes
from the block time of the snapshot slot.

References pinned to `e244b35ba70864c029411e81ed1bbd4dee4d2926`

- [Pump migration IDL](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump.json)
- [PumpSwap layout and pricing](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/PUMP_SWAP_README.md)
- [PumpSwap v2 fees](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/PUMP_SWAP_TRADE_V2.md)

## Runtime after Gate 4C approval

After Devnet deploy and market registration, run one command per terminal:

```text
node services/live/cli.mjs relay MINT MIGRATE_SIGNATURE
node services/live/cli.mjs keeper MINT
```

The relay checks the registry against the creation proof and known independent
publisher. A WSS vault subscription gives a slot hint. HTTPS polling continues
during disconnects and confirms every multi-account snapshot. The relay reads
the current Devnet feed before publishing so duplicate slots, time regressions
and pending confirmations do not generate fresh sequence numbers. Invalid
snapshots are skipped and the existing on-chain freshness gate expires them.

The keeper binds to the same registered Devnet market, checks the separate
keeper key, reconciles confirmed market-book logs in a bounded window, and
simulates every candidate settlement before signing and sending to Devnet.
The startup window covers up to four pages of 24 signatures. Beyond that
budget the process reports degraded health, preserves its cursor and requires
a separately reconciled starting history. Both loops emit an ISO timestamp,
status, retry interval or last success and apply bounded backoff. Codespaces
must stay running for these processes. Operational signers are verified
against the approved public addresses. The script reads only the oracle or
keeper role key from `~/.dardo-custody/`.

All business writes are Devnet-only. Mainnet is used solely for PumpSwap
reads. Mark-at-settlement remains enforced by the program, and single-source
live leverage is capped at 10x.

## Approved public identities

| Role | Public key |
|---|---|
| Program | `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM` |
| Deployer | `48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh` |
| Upgrade | `EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP` |
| Admin | `3eB9UaVLQHpkDYBp86WAXwJT9dSSZ8oFcmdV5wRWmTMs` |
| Risk | `HzTX6vASV7fDxco7Xao6uvcCQszApWtnGXGZbYAadJmx` |
| Oracle | `d3at7TwCocq3EnkvERgoSpxwZUiQUwuXSnNaZx6HWKh` |
| Keeper | `C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ` |
