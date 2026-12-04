# Gate 5E-R · Upgrade and recovery rehearsal

Gate 5E source pinned at `0cf210fa29831a6feace8f5685bcd46d21f68750`. This checkpoint contains local and read-only evidence. **The native rehearsal of Devnet's automatic resize profile remains blocked. The live command sequence is for review and a separate owner authorization.**

## Reproducible artifacts

| Artifact | Source | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Previous | `ab4442477b8eb268cd11fb55a7b6c7ba587b1663` | 640,832 | `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9` |
| Candidate | `0cf210fa29831a6feace8f5685bcd46d21f68750` | 640,856 | `af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b` |
| IDL | Both source revisions and generated candidate IDL | 91,060 | `7531598cd62ac7751349044762b3661103d73affce2bcc14a5b5b405afc6a34a` |

Each ELF was rebuilt from its own checkout and matched the saved artifact byte for byte. Both are little-endian ELF64 BPF with flags `0x3`. Run this from the root of each checkout with the pinned toolchain from [TOOLCHAIN](../TOOLCHAIN.md), setting `OUT` to a different absolute output directory for each revision. Cloud reused the Gate 5E isolated build driver cache. The driver used cargo-build-sbf 4.3.0, platform-tools v1.57, SBF Rust `1.95.0-dev (ae660768a 2026-08-17)` and host Rust 1.89.0.

```bash
RUSTUP_TOOLCHAIN=1.89.0 cargo-build-sbf --arch v3 --tools-version v1.57 \
  --skip-tools-install --manifest-path programs/adaptive-perps/Cargo.toml \
  --sbf-out-dir "$OUT" -- --locked
sha256sum "$OUT/adaptive_perps.so" packages/idl/adaptive_perps.json
readelf -h "$OUT/adaptive_perps.so"
```

## Local execution and Devnet preflight

- **PASS in LiteSVM 1.6.3, manual extension profile.** Ephemeral payer and authority. The actual loader rejected 24 and 10,239 bytes with `InvalidArgument`, accepted 10,240 bytes, and charged 52,019,200 lamports of additional local rent and 5,000 lamports of transaction fee. A wrong upgrade authority was rejected. Upgrade and rollback both finalized in the local bank with 10,000 lamports of fees each and reclaimed the respective seeded buffer rent. Computational consumption was 2,520 CU per loader operation. Program, ProgramData authority, market, vaults, margin, feed and user balances reconciled. A simulated IDL-built `initializeUserMargin` succeeded with each binary after its deployment slot.
- **PASS on manual-profile padding.** The extension left 651,072 bytes of executable capacity. The candidate had 10,216 zero padding bytes and full payload SHA-256 `7587e08c439e4bc6ee8708f94bd7dd5bd8e2bea8f395032bb3d063b189239a8c`. Rollback restored the old ELF with 10,240 zero padding bytes and full payload SHA-256 `fa2372dc5e94d8c74a8e87095eacb50067bedb1960814465761324185c34bdcd`. Both ELF prefix hashes matched the table independently of padding.
- **BLOCKED on native automatic resize.** The pinned Agave 4.5.0-rc.1 local validator stopped before usable RPC with `fs/src/dirs.rs:12:9: assertion failed: io_uring_supported()`. LiteSVM continued to reject an unextended upgrade with `ProgramData account not large enough` when asked to activate SIMD-0433. Its manual-profile PASS is not evidence for Devnet's automatic resize path. Repeat on a Linux host capable of running the pinned native validator, with SIMD-0433 active. Exercise upgrade and rollback without manual extension and require exact ELF lengths and rent after each. A local launch can use `solana-test-validator --ledger "$EMPTY_LOCAL_LEDGER" --bind-address 127.0.0.1 --rpc-port 18899 --faucet-port 19900 --deactivate-feature 5Ach9H8V5NCNDQg7Md6HnJmVttF3tzHwiWWucnnFd4jz --mint "$EPHEMERAL_PAYER_PUBKEY" --upgradeable-program "$PROGRAM" "$PREVIOUS_ELF" "$EPHEMERAL_AUTHORITY_PUBKEY"`. Use local buffers and `--url http://127.0.0.1:18899` with ephemeral keys throughout that rehearsal.
- **PASS on the Devnet read-only snapshot.** Helius reported Agave `4.4.2` at finalized slot `529282080`. The program `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM` links to ProgramData `EYnXu1qmsJ5dMfrci11gRYt4GsH2ktNuofzzzfvmMz4g` with authority `EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP`. Deployment slot `529166142` still held the previous ELF exactly. SBPFv3 activated at `461808000`, legacy deployment rejection at `528768000`, the minimum manual extension at `470880000`, and SIMD-0433 at `528336000`. SIMD-0685, which removes manual extension, was inactive. Therefore a Devnet `Upgrade` using an exact-size buffer is expected to resize ProgramData automatically to the candidate ELF and shrink it on rollback. Manual extension of 24 bytes is invalid and unnecessary on this profile. [Agave v4.4.2 loader](https://github.com/anza-xyz/agave/blob/v4.4.2/programs/bpf_loader/src/lib.rs)
- The finalized inventory at slots `529282081`, `529282205` and `529283043` returned the same digest `ea0158b1b0cbb2c602d2e2d8472a772365a457e7b5529ec9799805246a727716`. There were 24 program-owned accounts, two market books, no TradePosition accounts and zero aggregate locks, OI and reserves in each book. Margin and LP sums and physical vault backing reconciled. Two archived Gate 4D Pilot accounts were identified and checked against their canonical PDAs and the Gate 4D layout. Their bytes are part of the digest. A finalized snapshot cannot establish the state of owner wallets, pending signatures or worker processes.

```bash
DARDO_PREVIOUS_ELF="$PREVIOUS_ELF" DARDO_CANDIDATE_ELF="$CANDIDATE_ELF" \
  node --test tests/operations/gate5e-rehearsal.test.cjs
```

## Devnet costs in lamports

| Item | Read-only quote |
| --- | ---: |
| Existing ProgramData rent | 1,650,587,875 |
| Candidate ProgramData rent | 1,650,649,675 |
| Rent increase at automatic upgrade, recoverable at automatic rollback | 61,800 |
| Manual 10,240-byte growth for comparison | 26,368,000 extra rent plus 5,000 transaction fee |
| Candidate buffer rent | 1,650,629,075 |
| Recovery buffer rent | 1,650,567,275 |
| Two-signature write, buffer creation or finalization fee | 10,000 per message at the observed base fee |
| Approved payer balance at preflight | 6,119,174,450 |

With no priority price, the pinned CLI message shape estimates 732 chunks per artifact. Reserve 763 write fees, one creation and one finalization per artifact. This gives 7,650,000 lamports in non-recoverable fees per cycle, with a conservative 3,316,558,150-lamport peak for staging both buffers including candidate rent growth. The live checks below cap the quoted inputs at that observed budget. The rent is working capital. Each finalized upgrade consumes its buffer and spills unused lamports to the fee payer. Requote before staging. An incomplete upload or an ambiguous receipt requires reconciliation and a newly approved budget before another signature.

## Owner runbook · review before authorizing

First complete the native SIMD-0433 rehearsal above. Independently reconcile prior signatures for all affected owners and confirm both markets are flat and relay and keeper are stopped. Keep the two audited ELFs, the checkpoint and both local buffer signer files under owner custody. The commands use the pinned Agave CLI `4.5.0-rc.1`, an explicitly approved Devnet RPC and the approved payer and authority only. Use a private shell without history tracing or shared process access. Separate approval is needed before staging, upgrade, and any later rollback or buffer close.

**Read-only guard.** Set the paths and endpoint privately. The script checks hashes, genesis, exact executable and linked authority, both markets, solvency, features and costs.

```bash
set -euo pipefail
set +x
umask 077
: "${DARDO_UPGRADE_RPC:?set the approved Devnet HTTPS RPC privately}"
: "${PREVIOUS_ELF:?set the verified prior ELF path}"
: "${CANDIDATE_ELF:?set the verified candidate ELF path}"
: "${PAYER_KEYPAIR:?set the approved payer signer path privately}"
: "${UPGRADE_KEYPAIR:?set the approved upgrade signer path privately}"
export DARDO_UPGRADE_RPC NODE_USE_ENV_PROXY=1
PROGRAM=GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM
PAYER=48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh
AUTHORITY=EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP
test "$(solana --version | awk '{print $2}')" = 4.5.0-rc.1
test "$(solana-keygen pubkey "$PAYER_KEYPAIR")" = "$PAYER"
test "$(solana-keygen pubkey "$UPGRADE_KEYPAIR")" = "$AUTHORITY"
RUN_DIR=$(mktemp -d)
preflight() { node services/deploy/gate5e-preflight.mjs "$PREVIOUS_ELF" "$CANDIDATE_ELF" "$@"; }
dardo_solana() { solana --url "$DARDO_UPGRADE_RPC" --commitment finalized --keypair "$PAYER_KEYPAIR" "$@"; }
preflight previous > "$RUN_DIR/before.json"
export DARDO_EXPECTED_INVENTORY
DARDO_EXPECTED_INVENTORY=$(jq -er .inventory.digest "$RUN_DIR/before.json")
jq -e '.payerLamports >= 3316558150 and .fees.writeFee == 10000 and .fees.finalizeFee == 10000 and
       .rent.candidateBufferRent <= 1650629075 and .rent.previousBufferRent <= 1650567275 and
       (.rent.candidateRent - .rent.previousRent) <= 61800' "$RUN_DIR/before.json" >/dev/null
```

**Stop here until the owner approves staging.** Preserve `RUN_DIR` and the buffer keypair paths across interruptions. Use explicit one-time approval, updated read-only verification, and exact-length buffers. For an interrupted upload, inspect the same buffer's owner, authority, lamports and ranges before deciding what to do. Never generate a replacement simply because the CLI timed out.

```bash
: "${OWNER_STAGING_APPROVAL:?record the separate owner approval before staging}"
preflight previous > "$RUN_DIR/before-stage.json"
jq -e '.payerLamports >= 3316558150 and .fees.writeFee == 10000 and .fees.finalizeFee == 10000 and
       .rent.candidateBufferRent <= 1650629075 and .rent.previousBufferRent <= 1650567275 and
       (.rent.candidateRent - .rent.previousRent) <= 61800' "$RUN_DIR/before-stage.json" >/dev/null
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN_DIR/candidate-buffer.json"
solana-keygen new --silent --no-bip39-passphrase --outfile "$RUN_DIR/recovery-buffer.json"
CANDIDATE_BUFFER=$(solana-keygen pubkey "$RUN_DIR/candidate-buffer.json")
RECOVERY_BUFFER=$(solana-keygen pubkey "$RUN_DIR/recovery-buffer.json")
dardo_solana program write-buffer "$CANDIDATE_ELF" --buffer "$RUN_DIR/candidate-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json
preflight previous candidate "$CANDIDATE_BUFFER" > "$RUN_DIR/candidate-staged.json"
dardo_solana program write-buffer "$PREVIOUS_ELF" --buffer "$RUN_DIR/recovery-buffer.json" \
  --buffer-authority "$UPGRADE_KEYPAIR" --fee-payer "$PAYER_KEYPAIR" --use-rpc --max-sign-attempts 1 --output json
preflight previous previous "$RECOVERY_BUFFER" > "$RUN_DIR/recovery-staged.json"
```

**Stop here until the owner approves the upgrade.** Reconfirm worker status and pending signatures. The guard verifies the entire staged candidate and runs an unsigned simulation of the exact loader instruction. There is no `program extend` on Devnet in this plan. Keep preflight and CLI feature checks enabled.

```bash
: "${OWNER_UPGRADE_APPROVAL:?record separate owner approval before upgrading}"
preflight previous previous "$RECOVERY_BUFFER" > "$RUN_DIR/recovery-verified.json"
preflight previous candidate "$CANDIDATE_BUFFER" > "$RUN_DIR/before-upgrade.json"
jq -e '.unsignedUpgrade.staged == "candidate" and .fees.finalizeFee == 10000' "$RUN_DIR/before-upgrade.json" >/dev/null
dardo_solana program upgrade "$CANDIDATE_BUFFER" "$PROGRAM" --fee-payer "$PAYER_KEYPAIR" \
  --upgrade-authority "$UPGRADE_KEYPAIR" --output json > "$RUN_DIR/upgrade-receipt.json"
DARDO_UPGRADE_SIGNATURE=$(jq -er .signature "$RUN_DIR/upgrade-receipt.json") \
  DARDO_USED_BUFFER="$CANDIDATE_BUFFER" preflight candidate > "$RUN_DIR/after-upgrade.json"
```

**Recovery, after separate authorization.** Establish the candidate's finalized receipt and current state first. Stop on any ambiguous receipt, feature or authority change, inventory mismatch, or open exposure. If later authorized physical smoke changed the inventory, explicitly reconcile its receipts and establish a new approved flat snapshot before recovery. Under SIMD-0433, rollback requires the exact 640,832-byte previous buffer and is expected to shrink ProgramData to the previous length with zero padding. Reconcile the refund of the previously added rent. An unused staged recovery buffer stays under owner custody until separately approved close or recovery.

```bash
: "${OWNER_ROLLBACK_APPROVAL:?record separate owner approval before recovery}"
preflight candidate previous "$RECOVERY_BUFFER" > "$RUN_DIR/before-rollback.json"
jq -e '.unsignedUpgrade.staged == "previous" and .fees.finalizeFee == 10000' "$RUN_DIR/before-rollback.json" >/dev/null
dardo_solana program upgrade "$RECOVERY_BUFFER" "$PROGRAM" --fee-payer "$PAYER_KEYPAIR" \
  --upgrade-authority "$UPGRADE_KEYPAIR" --output json > "$RUN_DIR/rollback-receipt.json"
DARDO_UPGRADE_SIGNATURE=$(jq -er .signature "$RUN_DIR/rollback-receipt.json") \
  DARDO_USED_BUFFER="$RECOVERY_BUFFER" preflight previous > "$RUN_DIR/after-rollback.json"
```

Gate 5 remains open. The owner must explicitly approve any live write. Both physical wallets and their finalized receipts remain separate acceptance work.


## Native automatic resize acceptance — owner Codespaces

The prior native-environment blocker and same-slot guard were resolved in Codespaces. The owner ran the pinned rehearsal at e6fb829f22067bbb0acdcab729ed871a990d7fe9 with Agave 4.5.0-rc.1, verified exact ELFs and IDL, ephemeral authority/payer and local-only RPC. The source feature profile reported SIMD-0433 active and SIMD-0685 inactive (harness assertions passed).

| Local loader operation | Finalized slot | Capacity | Rent (lamports) | Fee | CU |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial deployment | 0 | 640832 | 4461394800 | — | — |
| Automatic upgrade | 3 | 640856 | 4461561840 | 10000 | 2370 |
| Automatic rollback | 6 | 640832 | 4461394800 | 10000 | 2370 |

Local upgrade signature: 3otmcxv7YnftGLyEUBUdL4oAUoSgKYz9MTZCKyrzWzCQxuVLVP9w9NMwXCsjCUBw1sbVETAfGoewjQhhJtuDEqWj.
Local rollback signature: 5YwMp2P7dDe7CEAuvrD4HKJVozkoH2KrUnzn5moFZJFGg5PXdVM1xA1v3GPB6t6JyYXQtrCc8LKKNHdrBcrqaBzq.

Both exact ELF hashes matched, padding was zero, both buffers were consumed, authority/program checks and payer/rent conservation passed. Local rent increase 167040 was fully reversed; not the Devnet rent quote of 61800. The harness printed NATIVE_AUTO_RESIZE_AND_ROLLBACK_PASS, then web3.js emitted repeated localhost WebSocket connection-refused messages after validator shutdown. Owner interrupted the lingering process. Functional loader rehearsal PASS, normal process exit not established. Commit ef16ea8d189bed503f5fc150d00c5f6d3e0d2799 replaces WebSocket confirmation with bounded HTTP status polling; cleanup change not rerun. No repeat native loader execution required for the already captured functional evidence. Native seeded buffers isolate loader behavior; the earlier LiteSVM tests cover financial account invariants, and previous native recovery tests cover chunk upload; this is not a full end-to-end Devnet deployment.

The native auto-resize blocker is resolved for the tested local profile. Live upgrade remains unauthorized: refresh read-only preflight, independently confirm stopped workers and no pending owner signatures, verify owner signers and obtain separate staging and upgrade approvals per runbook. No Devnet writes performed here.
