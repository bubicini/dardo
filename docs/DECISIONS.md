# Architecture decisions

## ADR 001 — Anchor scaffold and local SBF verification

Use Anchor 0.32.1, Agave 2.3.13 and LiteSVM 0.3.3 (web3.js 1.x) for the first executable checkpoint. The Anchor CLI scaffold is the source of the program layout and the probe is project code. Its public program address was generated locally for isolated tests. The probe will be replaced by the protocol instructions as the core takes shape. A dedicated Devnet deployment key and authority are reserved for the deployment gate.

The official Solana Next.js + Anchor template includes cluster switching and a personal SOL vault. The V2 architecture calls for dedicated protocol vaults and stricter cluster policy, so use the Anchor scaffold and a small Next.js app with no wallet or RPC write UI at Gate 0.

## ADR 002 — Reference-only study of upstream candidates

No upstream application or risk-engine source was imported. Standard SDK and test dependencies are pinned with lockfiles.

| Candidate | Reviewed | Decision |
|---|---|---|
| Percolator (Apache-2.0) | README and risk-engine separation | Consult patterns. Keep reserved bounded payoff, isolated vaults and V2 math. |
| Percolator Program (Apache-2.0) | INVARIANTS.md | Consult rollback, account and generation coverage. Do not reuse wrapper or ABI. |
| Percolator Match (Apache-2.0) | README and bid/ask rounding | Consult directional rounding. Matcher CPI and spread are outside P0. |
| Percolator CLI (license unconfirmed) | README and deployment-oriented tooling | Do not reuse its client or config. |
| Percolator Launch (Apache-2.0) and Perk (MIT) | Launch README, Perk proof specification | Consult UX and proof coverage. Do not import UI, program IDs, protocol SDK or wallet flow. |

## Gate 3B registered-source boundary

A registered source requires the admin and risk authority to authorize one
pool, program, network and creation time for a proposed market. A distinct
publisher signs subsequent observations. An external chain's source slots
are ordered only against that same registered source. The publisher trusts
and attests the source snapshot. Gate 4 will validate the external adapter
and real market data. A registered publisher cannot act on the market's
positions. This gate enables the single-source cap of 10x. Higher eligible
tiers remain covered in pure risk and fixture tests.

The zero-copy ring preserves bounded execution cost. Trading evaluates
freshness and both TWAP windows against the current Clock. Expired or
unusable observations block pricing. Free margin remains available.
Separate fixture and default SBF builds preserve the existing test market
boundary. Custody, payoff and fee calculation remain shared.

Delegation uses a persistent PDA per trader and market. Signed expected
generations invalidate earlier permissions, including after reauthorizing
the same signer. The owner remains the settlement and position-rent
beneficiary. The owner, delegate, transaction fee payer and rent sponsor
each have explicit roles. The SDK and loopback UI keep no session private
keys in client storage.

## Gate 5D-A private Devnet RPC boundary

The terminal uses a same-origin gateway to a fixed Helius Devnet HTTPS
endpoint. A private Codespaces port or loopback is the access boundary.
The application adds scoped operations and per-process volume limits.
Public and multi-instance exposure require separate authentication and
distributed quota controls. The terminal can use the public Solana RPC
only through the separate read-only benchmark. [Gate 5D-A checkpoint](checkpoints/gate-5d-a.md)
