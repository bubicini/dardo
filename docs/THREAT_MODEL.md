# Threat model

| Surface | Control required before enabling the affected flow | Residual risk |
|---|---|---|
| Substituted vault, market, position or feed | Program ownership, PDA seeds, canonical bumps, explicit account association and signer constraints | Upgrade authority can replace program logic |
| Double settlement or reopened identity | Persistent owner nonce, one-shot removal of position, atomic vault and OI changes | Account contention can delay execution |
| Malicious relay or stale prices | Source identity/version, strict ordering, freshness, duration-weighted guardrails and breaker | Relay controls attestations within guardrails. Outages can lock margin |
| Keeper misrouting or reward abuse | Program derives reason and owner ledger. Permissionless reward funded from the remaining gross only | Zero reward and congestion may reduce liveness |
| Lost session key | Scope open/close, caps, generation, cumulative spend and expiry, no withdrawal | Attacker can trade until session expires or owner revokes |
| Reserve exhaustion, rounding and LP dilution | Per-position reserves, checked bounds, flat-state LP share operations and signed minima | LP losses and adverse selection remain possible |
| Environment, supply chain and credentials | Secret store, lockfile, cluster validation, isolated test keys and restricted RPC exposure | External services may throttle or go offline |

Actual account constraints, feed validity, keeper liveness and session tests
are required by subsequent gates. See the [invariant matrix](INVARIANTS.md)
for present evidence.
