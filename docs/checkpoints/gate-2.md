# Gate 2 — Dardo native SOL trading vertical

The `gate-2` tag identifies the December 2, 2026 local checkpoint.
The fixture market uses deterministic, authenticated prices on localnet
and LiteSVM. The separate default SBF rejects fixture initialization.

| Verification | Result |
|---|---|
| Financial tests | PASS. 12 Python tests, 8 Rust tests and 26 TypeScript cases |
| SBF and IDL | PASS. Default Anchor SBF, feature-gated fixture SBF, and generated JSON and TypeScript IDL |
| LiteSVM | PASS. Full SOL vertical, rollback and stale-price handling, fixture exclusion from default SBF, and the original probe |
| Agave local | PASS. Real upgrade-authority initialization, market proposals and complete native SOL vertical |
| Confirmed balance UI | PASS. Web server reported 8 SOL reserved, 7.988 SOL available margin and 2 SOL locked from the same local Agave market |
| `pnpm verify` | PASS. Includes TypeScript, Next.js production build and Playwright smoke |

Both trade runtimes checked the vault lamports against the LP, margin and
fee ledgers and the keeper reward. Cases cover independent opposing
reservations, long CAP, short KO, voluntary close, withdrawals, wrong
authorities, out-of-order prices, signed limits, account substitution,
repeat settlement, nonce reuse, and rent and donation preservation.
LiteSVM also checked rollback after a successful opening instruction
followed by a rejected withdrawal.

The [protocol spec](../PROTOCOL_SPEC.md) records account sizes and the
fixture trust boundary. External Helius integration is deferred and does
not block the local checkpoint. Gate 3 covers the live oracle, replay
tooling, sessions and the keeper. The user will review quota before Gate 3.

SHA-256 of the verified SBF artifacts.

```text
0a0a6ac2ae70942e08953932e740d3b5ebb457e98bd61c9ec96ab07dbbcee078  target/deploy/adaptive_perps.so
be7b4cb6dd8aa7b6c3096fc20cc5935adf2a605aea9aa5ade5bf5670b0c29680  target/fixtures/adaptive_perps.so
```
