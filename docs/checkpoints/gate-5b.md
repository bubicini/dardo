# Gate 5B — Owner-signed R07 integration

The work starts at `babcbbaa14a530007b2060559ebb4b849bc8f5db`. The preceding commit, `776560918530f2414902a149784e599c14072574`, is the approved Gate 5A R07 port. The tested implementation commit is `95d67e221017a673bbecf00908427941f4d439b7`. The main terminal is served at `/`, the offline R07 fixture at `/preview`, and the local inspector at `/inspect`. `DARDO_LOCAL_READS=1` also preserves the inspector entry at `/`.

## Runtime

- The V1 adapter pins the canonical TROLL/SOL market and PumpSwap source from the Gate 4C checkpoint. The read endpoint accepts only an optional owner address. It verifies Devnet genesis, account ownership and discriminators, canonical PDAs, source identity, account backing, and the effective oracle state using the confirmed Clock sysvar. A trader snapshot verifies the margin nonce and locked lamports across position discovery.
- The terminal uses the SDK's integer quote and instruction builders. It checks projected market admission, free margin, wallet SOL, network fee and rent. The position, vault and receipt views reflect confirmed state. Historical candles, market change and transaction history display unavailable when their verified data is absent.
- Phantom signs the reviewed Devnet transaction message locally. The UI validates the returned signature and immutable message, simulates before and after wallet consent, and reconciles confirmed state before clearing the pending transaction. The browser retains only the pending signature and last valid block height, and checks finalized expiry and signature status before a retry. Opening and closing bind the reviewed oracle sequence and signed limits.
- Accessible custody controls cover margin initialization, deposits and withdrawals, both trade directions, closes and flat-state LP deposits and withdrawals. Session inspection and owner-signed revocation are enabled. The terminal displays session authorization as unavailable. Trading uses the owner signature. The public terminal uses the deployed V1 source cap of 10×.

To run the web app, use `pnpm dev` or `pnpm build:web && pnpm --filter @adaptive-perps/web start`. The snapshot route reads Helius using a server-provided `HELIUS_FREE_API` or `HELIUS_API_KEY`, with a public Devnet read fallback. Browser submissions use the public Solana Devnet endpoint. The environment that hosts the web app and the trader's browser need access to their respective endpoints.

## Changed files

- The main and fixture routes are in `apps/web/app/page.tsx` and `apps/web/app/preview/page.tsx`. `apps/web/app/api/terminal/route.ts` serves the scoped snapshot. `apps/web/app/r07/live/` owns protocol state, quotes and signatures. Shared R07 components render the two routes.
- `packages/sdk/instructions.ts` adds the typed margin and LP instruction builders and signature encoding. `tests/browser/`, `tests/support/terminal.cjs` and `tests/fixtures/terminal.test.mjs` cover the browser flow, fixture boundary and focused admission and confirmation behavior.

## Verification

- Cloud execution passed `pwd`, `git status` and `node --version` in `/workspace/dardo`, with Node v24.22.3. The workspace uses pnpm 10.33.0.
- The deployed ELF was independently read from Devnet ProgramData and checked against the Gate 4C SHA-256 `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9`. The checked-in IDL SHA-256 is `7531598cd62ac7751349044762b3661103d73affce2bcc14a5b5b405afc6a34a`. That ELF was loaded locally in LiteSVM. The browser fixture provisions isolated accounts, advances the local Clock, feeds synthetic observations through the V1 program and checks ledger and spendable vault balances after wallet-signed transactions.
- `pnpm test:reference` passed 12 tests, `cargo test --locked -p adaptive-perps` passed 9 tests, the SDK golden suite passed 26 tests, the terminal unit suite passed 2 tests, `pnpm test:replay` passed 5 tests and `pnpm test:live` passed 34 tests. The focused deployed-SBF loader/oracle command below passed 3 tests.
- `pnpm -r typecheck` and `pnpm build:web` passed. The nine Playwright tests passed, including the localhost inspector's owner-signed revocation, the two-sided trading and custody flow, stale and ambiguous transactions, wrong cluster, rejected signatures, account change, duplicate consent, and the three-viewport checks.
- The four focused R07 regressions passed again on the final build. The 18 screenshots from `/preview` matched the approved R07 port at 1440×900, 1280×720 and 390×844. All images had the same dimensions and zero pixels with an RGB channel delta greater than 8.
- At confirmed Devnet slot 529136393, the production route returned a verified stale oracle and zero accounted LP capital. Its unsupported RPC query returned HTTP 400. The Cloud shell's direct probe of the public Devnet RPC returned `curl: (56) CONNECT tunnel failed, response 403`. Browser automation submitted local VM transactions. Devnet activity in this task consisted exclusively of reads.
- Agave 4.5.0-rc.1 started initialization but Cloud stopped it at `assertion failed: io_uring_supported()` in `fs/src/dirs.rs:12:9`. The earlier resource-limit message was `unable to increase the nofile limit to 1000000 from 16384; setrlimit() error: -1`. The native validator suite and full `pnpm verify` remain pending. The browser and local-chain verification use the LiteSVM fallback allowed by Gate 5B.

## Reproduction in Codespaces

Use a Codespace with the branch checked out and pnpm 10.33.0.

```sh
pnpm install --frozen-lockfile
rustup toolchain install 1.89.0 --profile minimal
bash scripts/bootstrap-sbpfv3-linux.sh "$PWD/.toolchain/sbpfv3"
export PATH="$PWD/.toolchain/sbpfv3/bin:$PWD/.toolchain/sbpfv3/solana-release/bin:$PATH"
pnpm build:program
pnpm build:fixture
pnpm -r typecheck
pnpm build:web
pnpm exec playwright install chromium
node --test --test-name-pattern='Default SBF|SBPF loader' tests/integration/vertical.test.cjs tests/integration/sbpfv3.test.cjs
pnpm test:browser
DARDO_VERIFY_UI=1 pnpm test:validator
```

The 18 visual comparisons against the original prototype remain recorded in the [Gate 5A checkpoint](gate-5a-r07.md). To rerun that comparison with the approved prototype files, pass the explicit sample route.

```sh
python tests/visual/compare-r07.py /path/to/dardo-ui-v7 http://127.0.0.1:3000/preview /path/to/evidence
```
