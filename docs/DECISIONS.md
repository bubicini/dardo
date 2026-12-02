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
