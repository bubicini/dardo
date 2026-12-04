# Gate 5E-B · Single-signature opening

This checkpoint follows [Gate 5E-A](gate-5e-a.md) at `e4f53044eb74a0c54494f3e944e3eea24825dbf5`. Both providers use the same engine. The existing R07 ticket and review dialog now take a connected wallet through margin in SOL, leverage and side to one wallet approval. Manual margin controls remain available.

| Verified margin state | Canonical instructions |
| --- | --- |
| Free margin covers collateral and the open fee | `openPosition` |
| Existing margin account needs funding | `depositMargin → openPosition` |
| New margin account | `initializeUserMargin → depositMargin → openPosition` |

The terminal computes the deposit as `max(0, collateral + open fee − verified free margin)` in integer lamports. It uses nonce zero for a new account and the verified nonce for an existing account. The review identifies the wallet deposit, maximum open fee, network fee ceiling, account rent and maximum wallet debit. New accounts show separate rent for the 96-byte margin PDA and 137-byte position PDA. Both rent quotes are read and compared independently through approval and submission.

The gateway reconstructs only the canonical compositions and account metas for the configured market. In composed opens it checks that the deposit is positive and bounded by the signed collateral and fee maximum. New accounts require the full amount and nonce zero. The terminal checks the exact shortfall against verified owner state before and after signing and refuses any change to the approved instruction bytes. Existing signature, Lighthouse, fee, simulation, confirmation and receipt reconciliation controls apply to the complete packet.

The deposit is bound to the last verified free-margin snapshot. As with other RPC-reviewed transactions, an independent balance change after the final read can leave extra SOL in free margin even though the debit stays within the signed maximum. A competing margin initialization or opening that changes the required account state or position nonce causes the composed transaction to fail atomically. LiteSVM exercised rollback after the deposit instruction had already run and opening failed. The accounts, margin deposit, reserves, capital and vaults rolled back. The normal transaction fee was charged.

## Local verification

| Provider fixture | New at 2× | Partial at 1× | Funded at 1× |
| --- | --- | --- | --- |
| Phantom | 122,494 CU and 673 bytes with a verified Lighthouse guard | 108,923 CU and 610 bytes | 84,420 CU and 586 bytes |
| Solflare | 126,309 CU and 625 bytes with an adjusted priority fee | 107,430 CU and 610 bytes | 82,913 CU and 586 bytes |

All six openings used exactly one approval and sent the same signed bytes the respective Wallet Standard fixture returned. The two new-account packets both reconciled the maximum network fee of 23,000 lamports. The packet ceiling was 1,232 bytes and the compute limit remained 180,000 CU. Each provider rejected a signed funding instruction mutation and a funding snapshot change during the wallet prompt, then independently reconciled the next approved open and close. The captured positive scenarios included both sides, wallet debit, nonce, margin and position accounts, LP capital, reserves and vault balances.

The focused suites cover 12 Python, 10 Rust and 142 Node cases through `pnpm test:math`, 10 LiteSVM cases through `node --test tests/integration/execution.test.cjs tests/integration/vertical.test.cjs`, and 11 gateway cases through `pnpm test:terminal-rpc`. Gateway tests reject reordered, extra or altered instructions and accounts. The LiteSVM suite verifies rollback for both new and existing margin accounts. `pnpm -r typecheck`, `pnpm build:web` and all 25 selected Playwright tests in `terminal.spec.cjs` and `gate5c.spec.cjs` passed.

This checkpoint uses the same ELF and unchanged IDL documented in Gate 5E-A. Follow its extension, upgrade and recovery plan before any separately authorized Devnet write. Physical tests of new, partially funded and fully funded openings remain pending with each wallet. Gate 5 stays open.
