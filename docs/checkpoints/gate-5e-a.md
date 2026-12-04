# Gate 5E-A · Bounded trade execution

The owner’s Solflare LONG 2× attempt used oracle sequence 889 with a review deadline of slot 529269503. The terminal returned `Account or quote changed. Review the transaction again.` The baseline rebuilt the signed instruction and presentation rows on both sides of the wallet prompt. An oracle publication changed their contents even at the same mark. The program independently required exact sequence equality. This reproduces the structural failure. The failed attempt’s refreshed quote and a submission receipt are unavailable, so its precise rejection path remains unconfirmed.

## Execution policy

- The terminal keeps its 32-slot review deadline. At the nominal 400 ms slot target this is about 13 seconds. Actual elapsed time varies. The program continues to enforce the deadline in the signed intent, inclusive of the last slot. Existing external SDK callers still supply that deadline.
- The SDK, terminal and program accept `signed <= current <= signed + 3` using checked or wide integer arithmetic. With the observed 5–6 second relay cadence, up to three updates may land in the terminal window, including one just after review. Either bound can independently reject a transaction. The relay cadence stays unchanged.
- The terminal checks fresh admission and financial limits before and after signing. A LONG can only enter at or below its signed limit and a SHORT at or above it. The open fee stays at or below the signed maximum and the close payout at or above the signed minimum. Terms and nonce remain bound for opening. There is no price tolerance outside the approved limits.
- The gateway still reconstructs the canonical transaction from the reviewed data supplied in the message. It does not derive new quote values. The program rechecks the authenticated feed and its existing freshness, coverage and TWAP status, and enforces price, fee, payout, authority, nonce and solvency at execution. The common program helper covers owner and delegated opening and closing. Permissionless settlement retains its existing path.
- Wallet support uses the shared transaction engine. Both simulations, exact signed-message validation and forwarding, Lighthouse checks, 180,000 CU policy, 23,000 lamport network fee ceiling and receipt reconciliation still apply.
- Gate 4D commit `df4fb82495ba50edd10989f1df4b451585438810` contains the same original exact comparison. Any later integration must port this policy and rerun its higher-leverage risk matrix. Neither Gate 4D nor Compact UX entered this branch.

## Build and account compatibility

| Artifact | Size or revision | Hash |
| --- | --- | --- |
| Integration baseline | Git commit | `ab4442477b8eb268cd11fb55a7b6c7ba587b1663` |
| Trade program source | Git blob of `programs/adaptive-perps/src/instructions/trade.rs` | `195ce28b4ccc08fb4895c43ac03568defc1ec671` |
| Candidate ELF | 640,856 bytes, ELF64 BPF, SBPF flag `0x3` | SHA-256 `af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b` |
| Previous verified ELF | 640,832 bytes | SHA-256 `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9` |
| Generated and checked-in IDL | Byte-identical | SHA-256 `7531598cd62ac7751349044762b3661103d73affce2bcc14a5b5b405afc6a34a` |

`pnpm build:program` passed with cargo-build-sbf 4.3.0, platform-tools v1.57, SBF Rust `1.95.0-dev (ae660768a 2026-08-17)`, host Rust 1.89.0 and Anchor 0.32.1. The release archive and driver source matched the checksums in `scripts/bootstrap-sbpfv3-linux.sh`. Cloud used an isolated cache under `/tmp` with a cache-path-only change to the build driver. The standard bootstrap uses the usual tool cache. A second build into a separate output directory produced the same ELF. The existing program’s instructions, account layouts, discriminators, PDAs and account sizes are unchanged. No account migration is required.

## Local evidence

- `pnpm test:math` passed 12 Python, 10 Rust and 141 Node tests. The Rust and SDK boundaries cover the same sequence, +3, +4, future sequences and integer overflow.
- `pnpm build:fixture` passed. `node --test tests/integration/execution.test.cjs tests/integration/vertical.test.cjs` covers 8 LiteSVM cases. They include owner and delegate opening and closing in both directions, favorable and adverse prices, maximum fee, minimum payout, expiry, invalid and stale sources, rollback of rejected instruction effects and ledger/vault reconciliation.
- `pnpm test:terminal-rpc` passed 10 tests. The gateway preserves canonical signed opening and closing packets byte-for-byte and rejects a substituted oracle account.
- `pnpm -r typecheck` and `pnpm build:web` passed. `pnpm exec playwright test terminal.spec.cjs gate5c.spec.cjs --workers=2` passed 23 cases. The suites use simulated Wallet Standard providers against the candidate SBF and real gateway validators. The verified Lighthouse deployment payload is loaded in LiteSVM. The provider evidence below is independent local evidence. Physical acceptance remains pending.

| Wallet fixture | Valid trades | Negative and regression checks |
| --- | --- | --- |
| Phantom | LONG/SHORT open and close with three updates across review, prompt, signed simulation and send. Guarded LONG used 83,910 CU and 634 bytes. | Same-length signed trade limit mutation, advance of four while signing, wrong cluster, declines, account changes, duplicate prevention, Lighthouse and fee cases, manual custody, LP and session revocation. |
| Solflare | LONG/SHORT open and close with three updates across review, prompt, signed simulation and send. Guarded LONG used 86,910 CU and 634 bytes. | Same-length signed trade limit mutation, advance of four while signing, wrong cluster, declines, account changes, duplicate prevention, Lighthouse and fee cases, manual custody, LP and session revocation. |

## Owner approval and Devnet recovery

There was no Devnet write or worker operation in this checkpoint. Runtime evidence here is local. The reported owner snapshot was flat with no pending receipt. Before authorizing an upgrade, independently reconcile pending signatures, positions, vaults, reserves and all markets in the program, including any Gate 4D exposure. Confirm relay and keeper are stopped only after safe reconciliation. Keep them stopped through artifact and chain verification.

One finalized read at slot `529276671` verified the Devnet genesis, both upgradeable loader accounts, their linkage and the authority stated below. The deployment slot was `529166142`. The ProgramData executable was exactly 640,832 bytes with no padding and matched the saved previous ELF SHA-256 `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9`.

1. In the owner-controlled environment, confirm the Devnet genesis hash `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`, program `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM`, its loader-derived ProgramData `EYnXu1qmsJ5dMfrci11gRYt4GsH2ktNuofzzzfvmMz4g` and approved update authority `EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP`. Verify both loader accounts and the existing executable hash, including payload length and any ProgramData padding, against the earlier deployment evidence. Resolve any mismatch before proceeding.
2. Preserve the verified previous SBPFv3 ELF, previous integration commit and manifest. Rebuild the reviewed source and verify the candidate ELF and generated IDL. The candidate is 24 bytes larger than the observed ProgramData capacity. Calculate the extension rent, exact fee and approved payer budget, then rehearse the loader extension, upgrade and rollback on a compatible local validator. Simulate the exact loader instructions and get explicit owner approval for the extension and upgrade before either live write. The Gate 4C deployment flow pins the earlier artifact and is unsuitable for publishing this candidate unchanged.
3. If separately approved, use the existing authority under owner custody. Verify the finalized receipt and read back the Program, ProgramData, deployed bytes, deployment slot, authority and account/vault reconciliation. If any receipt is ambiguous, reconcile finalized state before another attempt. Test physical opening and closing in both directions using each provider under a separately approved, monitored Devnet smoke with a healthy oracle. Capture wallet, signed sequence and deadline, observed sequence, receipt, signed packet and reconciled financial state per provider.
4. If recovery is needed, reconcile outstanding signatures and restore flat exposure before replacing the executable. Under separate owner approval and the same cluster and authority checks, restore the preserved earlier ELF and client. Independently verify the finalized receipt and all affected accounts. If ProgramData has been extended, validate the previous ELF hash over exactly 640,832 bytes and verify that the remaining payload is zero padding. Escalate if exposure cannot be closed safely. A routine rollback must never strand a live position. Keep Gate 5 open.

One-signature funding and opening is outside this checkpoint. It needs independent proof of the exact reviewed shortfall, allowed instruction compositions, wallet debit and rent, packet/CU measurements and complete rollback on a failed open.
