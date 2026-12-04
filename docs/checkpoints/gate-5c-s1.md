# Gate 5C-S.1 — Physical wallet signing diagnosis

Approved application baseline `bc142af23106206a93855dda38345513253394e2` on `review/gate5b-integration`. The branch also includes owner document `6175170bdeeb68c0079c7b065fc9970ea732042a`. The current task requires a verified signed return and separate supervisor approval before implementing any new fee authorization. The earlier fee-parity document describes a proposal. [Prior compatibility checkpoint](gate-5c-signing-compat.md) · [Owner proposal](../GATE5C_FEE_PARITY.md)

## Physical evidence before changes

| Provider and operation | Owner evidence | Status |
| --- | --- | --- |
| Phantom LP deposit | Slot 529214777, successful initialization and deposit, 50,000,000 lamports and 50,000,000 shares, 5,000 lamports fee, 30,020 CU | Physical PASS from owner Helius receipt |
| Phantom LP withdrawal | Slot 529220284, successful withdrawal, wallet net +49,995,000 lamports, 5,000 lamports fee, 16,464 CU, LP capital and shares visually reconciled to zero | Physical PASS from owner Helius receipt and UI |
| Solflare LP deposit | Two separate 0.05 SOL attempts ended in `compute budget changed` before application broadcast. UI showed zero LP capital and no receipt | Physical FAIL. Returned opcodes, CU, price and fee still unknown. Independent owner-account reconciliation pending |

The Phantom receipts contain no Lighthouse according to the owner’s RPC evidence. This validates the physical LP lifecycle only. [Phantom deposit](https://explorer.solana.com/tx/29mXfy2TdRRPKaC4dY3jrqVgYGk98EhUa42LEapEZEXiNEKxGVfXaNxVH57uM9YbUkHsehKGUcYfkKwcuDzk7wF5?cluster=devnet) · [Phantom withdrawal](https://explorer.solana.com/tx/jeEUHP9jmTckJnzVaSrqNB77y4Z6j5QL86dFXkfr2jYBFqgsgtBPqNUkEEV6j1aCGhBc7Hqre2gzp1oEVidXQSC?cluster=devnet)

Dardo reviewed 180,000 CU, zero priority fee, 5,000 lamports network fee and 535,600 lamports rent. Solflare estimated a 23,000-lamport network fee and displayed a Codespaces domain warning. The 18,000-lamport difference between estimates suggests a priority fee. It gives no signed CU limit, CU price, opcode, or payable fee. The baseline validator compares resolved Compute Budget instructions before broadcasting. The category establishes a difference in that list. The absence of application broadcast follows from the control flow. The UI and absent receipt alone do not independently reconcile the wallet's chain state.

The brief also reported intermittent owner reads in a preceding checkpoint. RPC migration, latency benchmarking, withdrawal MAX/percentages, SOL equivalent of shares, clearing inputs after success and review-modal simplification remain separate backlog items.

## Supported signing interfaces

The pinned `@solana/wallet-standard-features` 1.5.0 signing interface accepts an account, serialized transaction and chain. Its documented options concern commitment and minimum context slot. The returned transaction may be modified. Solflare documents signing without submission. Its public SDK passes the serialized transaction to the selected adapter without a fee-preservation option. The web adapter sends the transaction to `signTransactionV2`. These interfaces provide no documented way to disable fee rewriting or insist on exact bytes in the installed extension. The extension's internal reason for the observed rewrite remains unknown. [Wallet Standard signing types](https://github.com/anza-xyz/wallet-standard/blob/c4d06f9f2668ebec3f2747c9fcf5e2382a2fc36f/packages/core/features/src/signTransaction.ts) · [Solflare signing guide](https://docs.solflare.com/solflare/technical/integrate-solflare/solflare-wallet-sdk) · [Solflare SDK source](https://github.com/solflare-wallet/solflare-sdk/blob/69a82c5d064f9e1c06bc4ea7848ae3d09021c3d3/src/index.ts#L88-L99) · [Solflare SDK web adapter](https://github.com/solflare-wallet/solflare-sdk/blob/69a82c5d064f9e1c06bc4ea7848ae3d09021c3d3/src/adapters/web.ts#L55-L64)

The public RPC attempt from Cloud was blocked with CONNECT tunnel HTTP 403. This workspace had no configured Devnet RPC or Helius key. The two Phantom receipts are therefore attributed to the owner. There is still no independent reconciliation of the failed Solflare attempts.

## Diagnostic checkpoint

Opt in by opening `/?wallet-budget-diagnostic=1#vaults`. This uses the shared signing-only API and the existing reviewed transaction. It runs the production verifier and displays only the rejection category, budget entries with positions and supported numeric values, counts of added, removed, replaced or moved entries, and Lighthouse instruction and decoded assertion counts. The priority estimate uses integer rounding from the two recognized budget instructions. If the returned packet is policy-valid, or if the canonical owner-signed packet differs exclusively in a recognized limit/price pair, the same Devnet RPC can quote the exact message via `getFeeForMessage`. The RPC receives the unsigned message for this read. Other rejected layouts and failed fee lookups show `unavailable`. The on-screen report is local to the page and contains no transaction bytes, signatures, account addresses or RPC credentials. [Solana fee formula](https://solana.com/developers/docs/core/fees/fee-structure) · [Read-only message fee RPC](https://solana.com/developers/docs/rpc/http/getfeeformessage)

Diagnostic mode discards the returned packet before signed simulation, pending receipt creation or broadcast, even if the verifier accepts the packet. It adds no automatic retry. The normal path still requires the exact reviewed 180,000 CU and zero priority price, compares the independently quoted final fee for equality, checks the maximum debit and preserves the existing Lighthouse path, signature verification, simulations, identity checks, locks, expiry and reconciliation. The inspector stays on its previous signing path.

A preselected positive priority fee could prompt the same rewrite and would change the charge the owner reviews. Switching to `signAndSendTransaction` would remove application control over final validation and submission. Both alternatives remain unimplemented. Any future authorization for replacements needs the physical signed values first, a shared canonical instruction policy, bounded CU, priority fee and total debit, known fee arithmetic, and explicit user consent before a new review and signature. The limits proposed in the earlier owner document are not active.

## Verification and owner action

Commands run in Cloud against the pinned Dardo and Lighthouse artifacts:

```sh
pnpm -r typecheck
pnpm build:web
pnpm test:math
DARDO_LIGHTHOUSE_ELF=/tmp/dardo-lighthouse-devnet.so pnpm test:browser --workers=2
pnpm exec playwright test tests/browser/terminal.spec.cjs --grep "records Compute Budget" --workers=1
```

Typecheck and the production build passed. `pnpm test:math` passed 12 Python, 9 Rust and 124 Node cases. The full Playwright run passed all 25 existing regressions, including both complete local wallet lifecycles, both inspector cases and both pinned Lighthouse cases. The two new cases initially expected a zero share balance on an uninitialized LP account. The fixture correctly returns an absent account. Both cases passed in the focused rerun with the assertion corrected to check account absence and unchanged wallet balance and capital. The 18 R07 comparisons against `776560918530f2414902a149784e599c14072574` matched dimensions and had no pixels with RGB channel delta above 8.

The signed replacement fixtures use disposable Ed25519 keys and deliberately choose 200,000 CU and 90,000 micro-lamports/CU to reproduce a 23,000-lamport quote. These are synthetic inputs. The normal path rejects changed limit/price, duplicated, unknown or malformed opcodes, reordering, increased priority combined with a valid guard and a final fee above the exact reviewed fee. Diagnostic tests exercise both wallets and check zero sends for exact returns and mutated returns. Local Lighthouse cases use the pinned ELF. The previous native Agave startup failure in Cloud was `assertion failed: io_uring_supported()`. This task does not rerun that probe.

From the updated review branch in the existing Codespace, open the forwarded app at `/?wallet-budget-diagnostic=1#vaults`. Connect Solflare on Devnet, open a 0.05 SOL LP deposit review, check that it says **Compute Budget diagnostic only**, and approve the diagnostic signature once. Expected result is **Nothing submitted by Dardo**, the original and returned budget, the rejection category and either the diagnostic fee or `unavailable`. Share only the Dardo status notice. Keep wallet addresses, signatures, serialized bytes, seed phrases, private keys, RPC credentials and screenshots of the wallet prompt private. Further fee-policy work depends on this capture and supervisor approval.

## Gate 5C-S.2 follow-up

The owner supplied the physical signed budget values and authorized the Devnet-only bounded price policy. The next physical step is the normal Solflare LP retest described in [Gate 5C-S.2](gate-5c-s2.md).
