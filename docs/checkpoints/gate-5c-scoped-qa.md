# Gate 5C — Scoped QA

Tested implementation `36aa4640f4ccce4d5a5662676040064f10fdd8f0` on `review/gate5b-integration`.

## Deposit failure and review window

The prior implementation at `86dad9ba218d073c2cc4bcc42fa2ec7f42fa9ffa` rejected an LP deposit review for 0.05 SOL at +33 slots, before any wallet request. The common deadline in `planAction` caused that rejection. The owner observed the same expired-review error from Phantom with zero LP capital and no receipt.

Margin initialization and margin/LP deposits and withdrawals now have a 300-confirmed-slot review window, about two minutes at typical slot speeds. The review shows its deadline. An expired review requires a fresh review and explicit signature consent. Trading keeps the 32-slot bound, oracle sequence and signed limits, including a deadline check after the wallet returns and before submission. Live session revocation retains its separate 32-slot pre-sign review bound.

The terminal reconstructs each action from confirmed owner state, compares the exact reviewed instructions and minimum shares or proceeds, checks LP locks and wallet/ledger balances, recomputes fees and rent against a fresh network blockhash, and simulates before and after signing. Browser locks, immutable message verification, account/epoch checks and owner-scoped pending receipts cover both wallets. Diagnostics use stage-specific messages and display the waiting state after the signing request is invoked. Pending and ambiguous submissions reconcile by signature.

## R07 changes and captures

The live header stays pinned in all five views. Vault fields show their borders, units and focus state. The wallet dialog uses locally bundled Phantom and Solflare icons. The shared inspector chooser identifies its Localnet environment.

The captures below use disposable accounts in LiteSVM. The amounts and wallet states are fixture evidence.

| View | Desktop | Mobile |
| --- | --- | --- |
| Empty Vaults fields | [1440×900](gate-5c-captures/vault-empty-1440x900.png) | [390×844](gate-5c-captures/vault-empty-390x844.png) |
| Amount entered and focused | [1440×900](gate-5c-captures/vault-input-1440x900.png) | [390×844](gate-5c-captures/vault-input-390x844.png) |
| Wallet chooser | [1440×900](gate-5c-captures/wallet-chooser-1440x900.png) | [390×844](gate-5c-captures/wallet-chooser-390x844.png) |
| Transaction feedback | [Expired review](gate-5c-captures/custody-expiry-1440x900.png) | [Waiting for Phantom while scrolled](gate-5c-captures/wallet-waiting-390x844.png) |

The wallet SVGs were extracted from their adapter icon assets at Anza Wallet Adapter commit `3663416165b9a1af734c451e588b40cacd7091c1`. The bundled files contain local vector elements and have no external references. [Phantom source](https://github.com/anza-xyz/wallet-adapter/blob/3663416165b9a1af734c451e588b40cacd7091c1/packages/wallets/phantom/src/adapter.ts) · [Solflare source](https://github.com/anza-xyz/wallet-adapter/blob/3663416165b9a1af734c451e588b40cacd7091c1/packages/wallets/solflare/src/adapter.ts) · [Apache 2.0 license](../licenses/wallet-adapter-APACHE-2.0.txt)

## Verification

`pnpm -r typecheck` and `pnpm build:web` passed. The focused terminal and golden-vector command below passed 30 checks. The native Agave 4.5.0-rc.1 probe in Cloud exited with `assertion failed: io_uring_supported()` in `fs/src/dirs.rs:12:9`. The inspector/browser regression uses the existing LiteSVM fallback with the pinned program ELF. Manual signing with installed extensions remains pending.

- `pnpm test:browser --workers=2` passed 23 cases. The browser completed an LP deposit and withdrawal at +40 slots and rejected expired custody, changed LP terms, a new LP lock and a changed owner. It rejected a trade after +33 slots both before consent and after wallet latency. It exercised browser locking, account read and simulation failures, signature rejection, custody and trading with both wallets, receipt reconciliation and the localhost inspector. The focused capture run passed all 8 cases again.
- All 18 `/preview` comparisons with R07 commit `776560918530f2414902a149784e599c14072574` matched in dimensions, with zero pixels exceeding an RGB channel delta of 8 at 1440×900, 1280×720 and 390×844.

```sh
pnpm -r typecheck
node --test tests/fixtures/golden.test.mjs tests/fixtures/terminal.test.mjs
pnpm build:web
pnpm test:browser --workers=2
DARDO_GATE5C_CAPTURE_DIR=/tmp/dardo-gate5c-captures pnpm exec playwright test tests/browser/gate5c.spec.cjs
```

Prepare the pinned program artifact as described in the [Gate 5B Codespaces setup](gate-5b.md#reproduction-in-codespaces). On a machine with working Agave, the [wallet checkpoint](gate-5b-wallets.md#reproduction-and-manual-check) lists the focused native inspector command for each provider.

## Owner retest

Start the web app from this branch with `pnpm dev` in an environment that can reach the configured Devnet RPC. In a browser with the physical Phantom extension, open `http://localhost:3000/#vaults`, connect the Devnet test account and review a 0.05 SOL LP deposit. Allow more than 32 slots and fewer than 300, then choose **Sign with Phantom**. Check that the page reaches **Waiting for Phantom** and that the extension presents the reviewed request. Reject the prompt to check the error path without broadcasting. Repeat with Solflare. If signing still stops, record the exact stage and visible error.
