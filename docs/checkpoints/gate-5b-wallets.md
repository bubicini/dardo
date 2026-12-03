# Gate 5B-W — Phantom and Solflare

Implementation `ecf82eb5b6cee97614294e676acfcbbdba24f9b3` on `review/gate5b-integration`, based on `3ca7ba6973d90215a7c1b60348516eb2b9b32fc7`.

The live terminal and the localhost inspector use Wallet Standard to discover Phantom and Solflare. The selector uses the R07 dialog and tokens. Both providers use the same transaction path with the selected account and a signing-only Wallet Standard request. The terminal verifies the Devnet genesis, simulates before and after signing, checks the exact signed message and signature, and reconciles confirmed state. Switching wallets invalidates the previous review even if the address matches. Pending signatures and browser locks remain scoped to the owner address. The localhost inspector keeps its existing SDK revocation and checks the wallet and exact message before handing a signature back to the SDK. [Wallet Standard](https://github.com/wallet-standard/wallet-standard) · [Solflare adapter](https://docs.solflare.com/solflare/technical/integrate-solflare/using-the-solana-wallet-adapter) · [Solflare SDK](https://docs.solflare.com/solflare/technical/integrate-solflare/solflare-wallet-sdk).

## Verification

- `pnpm -r typecheck` and `pnpm build:web` passed. The golden and focused terminal command below passed 29 checks.
- `pnpm test:browser --workers=2` passed 15 cases. Both providers exercised the complete custody and LONG/SHORT lifecycle, local inspector revocation, rejected consent, wrong genesis, stale quotes, modified signed messages, account changes and duplicate clicks. Switching in both directions invalidated a review and an in-flight signature, and reconciled pending receipts only for the matching owner. The mocks exercised Wallet Standard registration, explicit connection, events and byte-based signing.
- The 18 `/preview` comparisons against approved port `776560918530f2414902a149784e599c14072574` matched in dimensions, with zero pixels exceeding an RGB channel delta of 8. Viewports were 1440×900, 1280×720 and 390×844.
- Browser grants and transactions use disposable keys and the pinned ELF in LiteSVM. Cloud Agave 4.5.0-rc.1 stopped at `assertion failed: io_uring_supported()` in `fs/src/dirs.rs:12:9`. Native-validator verification and manual testing with the installed extensions remain pending.

## Reproduction and manual check

Build the pinned SBF using the [Gate 5B setup](gate-5b.md#reproduction-in-codespaces) if the local artifacts are absent, then run:

```sh
pnpm -r typecheck
node --test tests/fixtures/golden.test.mjs tests/fixtures/terminal.test.mjs
pnpm build:web
pnpm test:browser
```

On a Codespace or a local machine with working native Agave, run the focused localhost inspector regression once per provider:

```sh
for wallet in Phantom Solflare; do
  DARDO_TEST_WALLET="$wallet" DARDO_MARKETS_ONLY=1 DARDO_VERIFY_UI=1 pnpm test:validator || exit $?
done
```

For the manual extension smoke, run `pnpm dev` and open `http://localhost:3000/#trade` in a browser with current Phantom and Solflare extensions and Devnet test accounts. Use **Connect wallet** to choose Phantom, then use the wallet button to switch to Solflare and disconnect. Verify the active label and account address after each transition. To check an actual signature on localhost, start the inspector with `DARDO_LOCAL_READS=1` against a loopback validator and use an ephemeral wallet account with an authorized test grant. On `/inspect`, load that market and owner, connect the matching extension, select **Revoke session**, and verify the resulting **Revoked** state.
