# Gate 5C-S — Wallet signing compatibility

Branch `review/gate5b-integration`, based on `e1f376752bfc3933575a957ebdf918761d434bcb`. The automated cases below exercise both Wallet Standard interfaces with real Ed25519 fixture keys and disposable LiteSVM accounts. Physical acceptance in Devnet remains open for each extension.

## Deployed Lighthouse identity

Observed by read-only Devnet RPC at slot `529197255`. The Solana genesis hash was `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`.

| Field | Verified value |
| --- | --- |
| Executable | `L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95` |
| Upgradeable loader | `BPFLoaderUpgradeab1e11111111111111111111111` |
| Linked ProgramData | `CJ5WEjifs4d77pEA9DpewppByFjHcAkNv3YYSuSoDk7c` |
| Deployment slot | `331168540` |
| Upgrade authority | `W1ckNjLqZ2UoijogQj9rMCacdFtn6KJm3Caxs1oPgdx` |
| Executable payload | 424,248 bytes, after the 45-byte ProgramData header |
| Devnet payload SHA-256 | `a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb` |
| Rebuilt payload SHA-256 | `a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb` |
| Reviewed source | `aea9d5a9197d1cec4c4a8da22442c1b73da1085a`, Lighthouse 2.0.0 |

The stripped build and deployed payload matched with `cmp`. The deployment remains upgradeable. The client reads both loader accounts at a common confirmed context before sending a guarded packet, checks their owners, states and link, pins the deployment slot and upgrade authority, and hashes the full executable. Submission uses that context as its minimum. An upgrade after the RPC read is outside the client's ability to pin atomically. The bundled audit refers to an older source revision, `293470dd73f6a2f746a0f7914395ab2b843abaeb`. The ABI decision uses the reviewed source and the byte comparison. [Pinned Lighthouse source](https://github.com/Jac0xb/lighthouse/tree/aea9d5a9197d1cec4c4a8da22442c1b73da1085a) · [OtterSec audit](https://github.com/Jac0xb/lighthouse/blob/9590da87a77f0f32091b6e5bf10d257d2f1d236f/audits/lighthouse_audit_final.pdf) · [Phantom security announcement](https://phantom.com/learn/blog/anti-spoofing-security)

The build uses Solana SBF platform-tools v1.41 for Linux x86-64, Rust `1.75.0-dev` (`6cc5efcd78429dde832e7ec5c55c5889af8fc62e`), Cargo `1.75.0` (`827d7a4d23b54dce51f1d1fb198bbd6cd2293abc`), and LLVM `17.0.6`. The locked crate uses Solana Program `1.18.8`. Extract the release archive into `tools` alongside the source checkout. Use a fresh build directory. For an already populated Cargo cache the build can run with `--offline`. [Platform tools v1.41](https://github.com/anza-xyz/platform-tools/releases/tag/v1.41)

```bash
git clone https://github.com/Jac0xb/lighthouse.git
cd lighthouse
git checkout --detach aea9d5a9197d1cec4c4a8da22442c1b73da1085a
mkdir -p tools
curl -fL https://github.com/anza-xyz/platform-tools/releases/download/v1.41/platform-tools-linux-x86_64.tar.bz2 \
  | tar -xj -C tools
lighthouse_root="$PWD"
cd programs/lighthouse
export CARGO_HOME="$lighthouse_root/cargo"
export RUSTC="$lighthouse_root/tools/rust/bin/rustc"
export CC="$lighthouse_root/tools/llvm/bin/clang"
export AR="$lighthouse_root/tools/llvm/bin/llvm-ar"
export RUSTFLAGS='-Zremap-cwd-prefix='
export CARGO_TARGET_DIR="$lighthouse_root/reproduction-target"
"$lighthouse_root/tools/rust/bin/cargo" build --locked --release --target sbf-solana-solana
"$lighthouse_root/tools/llvm/bin/llvm-objcopy" --strip-all \
  "$CARGO_TARGET_DIR/sbf-solana-solana/release/lighthouse.so" "$lighthouse_root/lighthouse.so"
sha256sum "$lighthouse_root/lighthouse.so"
cmp "$lighthouse_root/lighthouse.so" /path/to/devnet-payload.so
```

## Shared transaction policy

- Both providers receive a legacy transaction with a deterministic 180,000 CU limit and zero micro-lamports per CU. The fee is queried on the complete message and again on the exact final wallet message. Both simulations, the reviewed debit including rent, and the confirmed owner balance are checked before send. In the fixture a 2 SOL margin deposit debited 2,000,005,000 lamports including a measured 5,000-lamport network fee. The fixture calculates fees from the complete serialized message.
- The fast path requires exact serialized message equality. The only alternative on Devnet permits up to four appended Lighthouse `AssertAccountInfo` or `AssertAccountInfoMulti` assertions, exclusively the Borsh `Lamports` variant using non-CPI log ordinals 0, 1, 2, 4 or 5 as encoded by Borsh 0.10.3. The pinned processor dispatches to a check of `AccountInfo::try_lamports`. Each guard references exactly one original reviewed account. The packet cannot add a signer or a writable account, change existing privileges, alter the original resolved instructions, or add another program key. The sole added readonly program key has a pinned 424,248-byte executable, limiting additional loaded program data. Canonical payload length, per-packet assertion count, duplicate detection, the reviewed compute ceiling and the 1,232-byte packet maximum apply. Stateful instructions, unverified assertion kinds and CPI log modes are rejected. The inspector is loopback-only and admits exact messages on Localnet.
- The owner signature is verified against the actual serialized returned message. Canonical round-trip verification ensures that the signed simulation and broadcast carry identical bytes, including accepted guards. A failed assertion prevents broadcast. Expiry, current quote, owner and provider epoch, current cluster, Web Lock and pending receipt checks apply to both providers. An uncertain submission is reconciled by its owner and signature. Each provider gets the same review and feedback with categorized diagnostics that omit wire data, signatures and endpoint credentials.
- The original physical Phantom result remains undiagnosed. The owner reached signing and approved a 0.05 SOL LP deposit, then observed the earlier generic mismatch with zero LP capital and no broadcast receipt. Conditional fee injection and appended guards were reproduced in fixtures. The real packets returned by Phantom and Solflare will be classified independently during the owner retest. [Phantom priority-fee behavior](https://github.com/phantom/docs/blob/master/development-powertools/solana-priority-fees.md)

## Per-provider acceptance

In each automated live lifecycle, tests first reject a validly re-signed mutation for that action with zero new broadcasts, then separately sign, simulate, send and reconcile the reviewed action. The installer-independent fixture drives the Wallet Standard interface of each named provider.

| Action or check | Phantom automated | Solflare automated | Phantom physical Devnet | Solflare physical Devnet |
| --- | --- | --- | --- | --- |
| Initialize margin | LiteSVM | LiteSVM | Pending if absent | Pending if absent |
| Deposit margin | LiteSVM | LiteSVM | Pending | Pending |
| Withdraw margin | LiteSVM | LiteSVM | Pending | Pending |
| Deposit LP | Exact and pinned single guard | Exact and pinned single guard | Pending receipt | Pending receipt |
| Withdraw LP | Exact and pinned multi guard | Exact and pinned multi guard | Pending receipt | Pending receipt |
| Open LONG | LiteSVM | LiteSVM | Pending | Pending |
| Close LONG | LiteSVM | LiteSVM | Pending | Pending |
| Open SHORT | LiteSVM | LiteSVM | Pending | Pending |
| Close SHORT | LiteSVM | LiteSVM | Pending | Pending |
| Revoke existing session | LiteSVM | LiteSVM | Pending if valid grant exists | Pending if valid grant exists |
| Revoke in `/inspect` | Loopback LiteSVM | Loopback LiteSVM | Local acceptance pending | Local acceptance pending |
| Connect, signature request, decline | Browser fixture | Browser fixture | Owner observed before this change | Owner observed before this change |
| Timeout, identity change, same-owner provider switch, uncertain send, duplicate and receipt | Browser fixture | Browser fixture | Pending | Pending |
| Invalid fee, oracle sequence change, or expired trade | Browser and parser fixtures | Browser and parser fixtures | Pending | Pending |
| Valid conditional fee injector, invalid/missing signature, and message mutation matrix | 40 unit cases | 40 unit cases | Wallet behavior to classify | Wallet behavior to classify |
| Failing Lamports assertion or changed ELF | Pinned ELF and zero sends | Pinned ELF and zero sends | Wallet behavior to classify | Wallet behavior to classify |

## Verification commands

Use the [pinned Dardo build setup](gate-5b.md#reproduction-in-codespaces) for `target/deploy/adaptive_perps.so` (SHA-256 `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9`). The browser suite takes the 424,248-byte Lighthouse artifact verified above via `DARDO_LIGHTHOUSE_ELF`.

```bash
pnpm install --frozen-lockfile
pnpm -r typecheck
pnpm build:web
pnpm test:math
DARDO_LIGHTHOUSE_ELF=/absolute/path/to/lighthouse.so pnpm test:browser --workers=2
```

Typecheck and the production build passed. All 25 browser cases passed with the pinned ELF loaded. `pnpm test:math` passed 12 Python, 9 Rust and 110 Node cases, including 40 signing cases per provider. A direct LiteSVM probe also accepted a satisfied check and returned the guard instruction index for a failed check under each of the five allowed logging ordinals.

Measured on the signed local packets:

| Provider | Exact lifecycle max CU | Exact lifecycle max bytes | LP deposit with single guard | LP withdrawal with four Multi assertions |
| --- | ---: | ---: | ---: | ---: |
| Phantom | 82,917 | 586 | 34,054 CU | 20,364 CU |
| Solflare | 82,910 | 586 | 31,054 CU | 18,864 CU |

All 18 R07 preview comparisons against `776560918530f2414902a149784e599c14072574` matched dimensions, with zero pixels exceeding a channel delta of 8 across five views and Trade depth at 1440×900, 1280×720 and 390×844. The scoped live Vaults rule was exercised using Chromium's CDP `CSS.forcePseudoState`. The emulated state produced a dark inset, white text/caret and green focus border. Filling from a saved Chromium profile remains unverified. [Chromium capture at 390×844](gate-5c-signing-captures/vault-autofill-emulated-390x844.png)

The previous native Agave Cloud run stopped with `assertion failed: io_uring_supported()`. This checkpoint uses LiteSVM with the pinned SBF artifacts and does not repeat that native probe.

## Owner acceptance in Devnet

Run the same one-action-at-a-time lifecycle separately for Phantom and Solflare from this branch using test SOL. Start at Vaults and record the provider, visible result, confirmed receipt and before/after ledger for a signed LP deposit and withdrawal. Initialize margin if needed and fund it. Open and close LONG and SHORT only with the verified oracle and keeper active and sufficient LP capital. Withdraw final margin and reconcile shares, balances and flat positions. Revoke only a valid existing test grant. Reconcile any uncertain submission before retrying, switching providers or proceeding. Record the exact visible diagnostic for a rejected wallet return. The inspector can be exercised separately with the [local runbook](gate-5b-wallets.md#reproduction-and-manual-check).
