# Gate 4D Devnet release runbook

**Review only.** Gate 4C stays deployed. The checked-in executable procedure prepares and reconciles an upgrade of the original Program ID, `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM`, with the existing upgrade authority. The reviewed binaries are SBPFv3. `pnpm build:program` reproduces the pinned Gate 4C tree. `pnpm build:pilot` uses Rust 1.89.0, Anchor 0.32.1, cargo-build-sbf 4.3.0 and platform-tools v1.57 under the existing setup. Full instructions and revision evidence remain on the review branch.

## Action for the owner now

In the existing Codespace for the private repository, run this **read-only** check. It builds local files and queries Devnet using the configured RPC. It requests no new secrets, submits no transactions and charges no SOL.

```bash
cd /workspaces/dardo && git fetch origin && git switch review/gate4d-feasibility && git pull --ff-only &&
DARDO_SBPFV3_TOOLS="${DARDO_SBPFV3_TOOLS:-$HOME/.dardo-toolchain-sbpfv3}" &&
export PATH="$DARDO_SBPFV3_TOOLS/bin:$DARDO_SBPFV3_TOOLS/solana-release/bin:$HOME/.cargo/bin:$PATH" &&
unset SBF_SDK_PATH &&
corepack pnpm build:program && corepack pnpm build:pilot && bash scripts/gate4d/release.sh status
```

Expected result: `phase: baseline`, the exact hashes below, and a fresh quote. Return the public JSON for supervisor review. If the supervisor explicitly authorizes hosted verification afterwards, use **Actions → Local verification → Run workflow → review/gate4d-feasibility → Run workflow** once. That is the existing full local verification job on an Ubuntu runner. It was not launched during this review. [Dardo Actions](https://github.com/bubicini/dardo/actions/workflows/ci.yml)

## Separately authorized write phases

1. After approval of the status report and a Devnet-only funding decision, cover the reported deployer and admin shortfalls. Generate three dedicated replay keypairs in the existing private custody directory. Fund their public addresses to the reported role floors with free Devnet SOL. Keep Gate 4C's oracle and keeper keys out of the replay. This command creates keys locally and prints only public addresses. Re-running it keeps existing keys.

   ```bash
   umask 077
   for role in trader publisher keeper; do
     path="$HOME/.dardo-custody/dardo-pilot-$role-keypair.json"
     if [ ! -f "$path" ]; then
       solana-keygen new --silent --no-bip39-passphrase --outfile "$path" || exit 1
     fi
     chmod 600 "$path" && printf '%s ' "$role" && solana-keygen pubkey "$path" || exit 1
   done
   ```

2. Run `bash scripts/gate4d/release.sh upgrade --confirm` only after separate authorization. The script checks custody permissions and role addresses, waits for a prior transaction expiry barrier, rechecks genesis, feature activation, current ProgramData and funding, then initializes a deterministic loader buffer with no additional buffer key. A restart reconciles confirmed bytes and uploads missing ranges only. The exact upgrade message must pass unsigned Devnet simulation before it is signed. Check the confirmed transaction and ProgramData hash in its receipt. If confirmation is uncertain, run `status` before retrying. All amounts and written buffers stay on Devnet.
3. Run `bash scripts/gate4d/release.sh smoke --confirm` only after the pilot upgrade receipt has been reviewed. The script opens one synthetic V3 market using **0.1 SOL** of sponsor capital and a **0.04 SOL** nonrecyclable maximum gross LP outflow. It uses authenticated synthetic observations and on-chain time for the 30/300 second windows. It opens 100x positions with **0.002 SOL** margin and settles voluntary close, short KO and long CAP. Expected gross CAP is **0.008 SOL**, fees **0.00072 SOL**, and the book ends paused, flat, with LP capital and trader margin withdrawn. The existing fee vault retains fees. Capture the signatures printed to the terminal. The demo is one-shot and may take several minutes. A partial demo must be reconciled through the exit procedure.
4. For approved recovery use `bash scripts/gate4d/release.sh exit --confirm`, then `bash scripts/gate4d/release.sh drain --confirm`. The exit binary rejects new opens, activates no pilot books, and preserves settlement and withdrawals. Drain pauses the book, restores the last authenticated synthetic mark's time coverage if necessary and settles remaining demo positions. Run `bash scripts/gate4d/release.sh restore --confirm` only after reviewing the flat receipts. The program inventory must reconcile to the sealed envelope, with all V3 books paused and all open exposure, margin and LP balances zero. The procedure rechecks that before signing the exact baseline upgrade. All three loader phases retain the original Program ID and authority. If an RPC cannot enumerate the pilot books reliably, the restore stops.

## Price and custody separation

A V3 book carries a zero legacy leverage ceiling. The reviewed pilot ELF computes its higher ceiling from its own authenticated synthetic policy, while the original Gate 4C ELF rejects positive leverage even if an operator mistakenly activates that book after rollback. During the pilot, both LP and margin deposits require explicit opt-in through the exact pilot budget PDA. Existing Gate 4C clients omit this account. The SDK price path distinguishes the synthetic marker and the release script checks the source program, pool, publisher and market. A separate publisher key prevents accidentally sharing the live signer. It does not establish independent price integrity. A deliberate third party can opt in to a synthetic market by constructing the pilot instruction. The controlled demo uses its dedicated wallets, and other participants can delay restoration until their positions and balances are reconciled. No real-price market has been qualified above 10x.

## Evidence and resources

| Artifact | SHA-256 |
|---|---|
| Gate 4C baseline | `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9` |
| Pilot | `e7700c153a34c753c910c3aef62ef597d3f704280fb1f33c0aa9fa71936d530c` |
| Exit | `dceeae0c340505fa548d8ab11f31d141c749b3b103b04ed952c4ebd535f01108` |
| Pilot IDL | `a7e576d53fe58d0c1bebfe1362618bc082a73c33af0f9ac4c6f84ce3bc3aa90d` |

The read-only quote observed buffer rents of **1.793263475**, **1.772004275** and **1.650567275 SOL** for pilot, exit and baseline. Additional ProgramData rent was **0.142696200 SOL**. Expected fees for all three phases were **0.025612200 SOL**, and the reserve for up to three writes per pending range plus create and upgrade fees was **0.076746600 SOL**. The required conservative deployer reserve was **5.435277825 SOL** against **1.257791650 SOL** observed, leaving **4.177486175 SOL** to cover. The reserve covers recovery and does not spend money based on an expected refund. Role floors were **0.110909225 SOL** for admin, **0.012673925 SOL** for trader, **0.000920000 SOL** for publisher and **0.000010000 SOL** for keeper. The observed admin held **0.030000000 SOL**. Including the admin gap and three empty dedicated wallets, the combined conservative shortfall was **4.271999325 SOL**. Refresh the quote before any approved funding or signing. These are SOL units on Devnet. [Read-only receipt](evidence/gate4d/release-review-status.json)

Local verification exercised the actual 100x runbook against the SBPFv3 binary in LiteSVM, including atomic initialization, CAP/KO payouts, custody and flat teardown. The loader test created a deterministic buffer, reconciled a real partially written chunk, rejected a wrong authority and exercised upgrade, exit and restore with the production instruction builder. A failed unsigned simulation was tested to produce no send. LiteSVM required explicit extension in that test. Devnet reports automatic resizing, which remains subject to simulation on the actual funded buffer. The previous full Cloud verification reached its Agave stage and was blocked by the sandbox's `io_uring_supported()` assertion. No hosted run or Devnet transaction was performed for this review.
