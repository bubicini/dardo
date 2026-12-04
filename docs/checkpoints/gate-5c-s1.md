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
