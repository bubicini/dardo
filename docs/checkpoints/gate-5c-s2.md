# Gate 5C-S.2 — Bounded Devnet wallet priority fees

Approved baseline `55f3787300126a1c25c64e8ab42353dcdb04582a`. Application commit `48e7b6be18af5c0b2127e6d9786bd5c88a145663`. Work remains on `review/gate5b-integration`. Gate 5C-S and Gate 5 remain open. [Diagnostic checkpoint](gate-5c-s1.md)

## Physical evidence

The owner ran one Solflare Devnet diagnostic for a 0.05 SOL LP deposit at approximately 20:27 Monterrey on 3 December 2026. The reviewed message had two Compute Budget instructions with 180,000 CU and a zero price. Solflare returned two instructions with the same limit and a price of 100,000 micro-lamports/CU. Exactly one instruction was replaced. No instructions were added, removed or moved. The existing verifier rejected the changed price, and the read-only RPC quoted 23,000 lamports for the returned message, including the calculated 18,000 lamports in priority fees. The diagnostic showed no submission by Dardo, no Lighthouse instruction, and zero LP capital in the UI.

The prior Phantom deposit and withdrawal were physically confirmed at a 5,000-lamport network fee each. The Solflare diagnostic establishes the cause of that rejection. The earlier attempted Solflare deposits still lack independent chain reconciliation. Solflare has yet to complete a physical LP deposit, and neither provider's physical evidence exercised Lighthouse.

## Authorized policy and consent

| Bound | Value |
| --- | ---: |
| Compute unit limit | Exactly 180,000 CU |
| Initial price for both providers | 0 micro-lamports/CU |
| Returned price | 0 through 100,000 micro-lamports/CU |
| Expected network base fee for one signer | 5,000 lamports |
| Maximum priority fee | 18,000 lamports |
| Maximum total network fee | 23,000 lamports |

These bounds supersede the preliminary proposal in [Gate 5C fee parity](../GATE5C_FEE_PARITY.md). The shared Devnet terminal validates the exact two-instruction canonical prefix `SetComputeUnitLimit` followed by `SetComputeUnitPrice`. Both instructions take zero accounts. It checks exact encodings, the fixed limit, the inclusive price range and the absence of any further Compute Budget instructions. The exact-message path remains available. For a modified message the validator allows the price field and the existing bounded Lighthouse additions. The original resolved financial instructions, their order and data, account privileges, fee payer, signer set, blockhash, canonical packet and Ed25519 signature remain checked. The inspector continues to require its original exact reviewed budget on Localnet. [Solana fee structure](https://solana.com/developers/docs/core/fees/fee-structure)

The review shows the estimated and maximum network fees, rent when applicable, and the maximum total debit. The latter is the maximum wallet outflow for the reviewed action and includes its direct debit, rent and the 23,000-lamport ceiling. The user's signing click binds that review to the action and active owner/provider session. Dardo checks funds for the full ceiling before prompting either wallet. After signature, the fee quote for the exact returned message must equal `5000 + ceil(180000 * price / 1000000)` in integer lamports. Dardo rechecks the fee and debit bounds, rent, owner, balance, cluster, quote and nonce, expiry, both simulations, browser lock and pending status. The verified bytes are sent unchanged. Guarded submissions also require the pinned Lighthouse deployment check. [Message fee RPC](https://solana.com/developers/docs/rpc/http/getfeeformessage) · [Pinned Lighthouse policy](gate-5c-signing-compat.md#deployed-lighthouse-identity)

Reconciliation shows the network fee paid when the confirmed receipt matches the submitted signature, owner, slot and verified fee. Missing or inconsistent fee history leaves the fee amount hidden while confirmed balances still reconcile. Diagnostic mode remains sign-only and discards even newly allowed returns before signed simulation or broadcast. It does not create a pending receipt.

## Verification

```sh
pnpm -r typecheck
pnpm build:web
pnpm test:math
DARDO_LIGHTHOUSE_ELF=/tmp/dardo-lighthouse-devnet.so pnpm exec playwright test tests/browser/terminal.spec.cjs --grep 'authorized priority fee|records Compute Budget|executes pinned' --fully-parallel --workers=2
DARDO_LIGHTHOUSE_ELF=/tmp/dardo-lighthouse-devnet.so pnpm test:browser --workers=2
```

Typecheck and the production build passed. `pnpm test:math` passed 12 Python, 9 Rust and 140 Node cases. The 6 focused browser tests and all 29 cases in the full Playwright suite passed with the pinned Lighthouse ELF. The first focused pass exposed an incorrect test selector for the existing R07 row markup. The corrected tests verified the displayed values and all original acceptance conditions. In both fixtures, a 0.05 SOL deposit with the observed Solflare-style price replacement debited the amount, rent and 23,000 lamports exactly. The subsequent exact-price withdrawal returned 49,995,000 lamports. An intentionally inconsistent receipt withheld the displayed fee and still reconciled balances. Both fixtures rejected underfunding, over-cap price, an unavailable or inconsistent RPC fee and changed rent with zero broadcasts. Both confirmed the bounded price together with the real pinned Lighthouse ELF and rejected a changed Lighthouse deployment. Both diagnostic routes discarded the accepted replacement.

All 18 R07 `/preview` comparisons against `776560918530f2414902a149784e599c14072574` matched dimensions with zero pixels above an RGB channel delta of 8.

The Dardo and Lighthouse binaries are the pinned Gate 5C-S artifacts. The known native Agave failure in Cloud is `assertion failed: io_uring_supported()`. This checkpoint uses LiteSVM and does not repeat the Agave probe.

## Physical retest and backlog

From the updated review branch in Codespaces, open `/#vaults` in normal mode. Connect Solflare on Devnet to review one 0.05 SOL LP deposit. Check the estimated 0.000005 SOL network fee, maximum 0.000023 SOL and maximum debit including any displayed rent. Approve once. On confirmed receipt, compare the displayed paid fee and the change in shares and capital. Reconcile before any withdrawal, provider switch or retry. The existing Phantom physical evidence remains tied to the earlier baseline. Repeat under the new branch with Phantom after reconciling Solflare and restore the original LP position if the test deposit confirmed.

Independent reconciliation of the earlier Solflare attempts, Helius integration, shared idempotent read robustness, latency benchmarking, withdrawal MAX and percentages, SOL equivalent of LP shares, clearing inputs on success and review-modal simplification remain separate work.

## Physical LP follow-up

The owner subsequently completed deposits and withdrawals with both Solflare and Phantom on this baseline. [Receipts, bounded history observation, and outstanding physical checks](gate-5d-a.md#owner-reported-physical-lp-acceptance)
