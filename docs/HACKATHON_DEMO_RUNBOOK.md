# Demo and reproducibility runbook — draft

## Proposed recording (about 2 minutes, editorial suggestion)

Use one product narrative, not three product pitches. Keep the video in English, with R07 brand and readable captions.

| Segment | Visual | Narration |
|---|---|---|
| 0:00–0:15 | Dardo landing and terminal | Most long-tail tokens can be bought and sold on spot, but leveraged exposure is often unavailable. Dardo brings perpetuals to this market. |
| 0:15–0:45 | Public Alpha, clearly labeled simulation | Explore a market, set your margin and leverage, and open or close a simulated position. No wallet or real funds are needed for this public demo. |
| 0:45–1:15 | Existing Beta screenshots, then four Explorer receipts | This is our private Devnet pilot. We opened and manually closed both a long and a short at 100x using test SOL. Each used 0.05 SOL margin and 5 SOL notional. Four transactions finalized successfully. |
| 1:15–1:45 | Architecture diagram and accepted offline test summary | Dardo combines native Solana risk and settlement with its own price publisher, keeper and receipt indexer. Price integrity and funded capacity determine when a trade can open. Our optimized Beta passed 91 technical and two browser tests offline. |
| 1:45–2:00 | Public demo URL, final slide | One terminal, one protocol, integrated infrastructure. Trade the long tail. |

If an actual Beta recording is unavailable, use existing screenshots and real receipts with accurate captions. Do not reenact transactions in Alpha and present them as Devnet. Do not imply that the private runtime is currently live or publicly accessible.

## Public reproduction

1. Visit https://dardo-alpha.vercel.app without connecting a wallet.
2. Select a market; choose 0.05 virtual SOL, 100x, Long or Short.
3. Open a simulated position, use scenario price controls, manually close or observe KO/CAP and review history. Reload resets the virtual ledger.
4. Open the Devnet receipt links from [submission draft](HACKATHON_SUBMISSION.md) separately. These demonstrate historical transactions, not the Alpha's simulated operations.

## Source-level reproduction

For an authorized reviewer with repository access, Node 22 and pnpm 10.33.0 installed, use an isolated checkout. No operational secrets needed for the public Alpha or the following focused pure tests. Install project dependencies via the pinned lockfile if needed.

Alpha checkout `2115df3fb12ad5702b99bb4dfc3b17c5eb34fb1d`:
```bash
node --experimental-strip-types --test tests/fixtures/hackathon-alpha.test.mjs
corepack pnpm --filter @adaptive-perps/web typecheck
corepack pnpm --filter @adaptive-perps/web build
```

Optimized Beta source checkpoint `90404013f56cf1fe2edea7fb9df1c25fd4fc54c2` (clean isolated checkout, existing pinned dependencies and Chromium, no private dotenv or credentials):
```bash
bash scripts/beta-p0e-offline.sh
```

Accepted owner Mac result: 35/35 focused, 56/56 regressions, typecheck and production build PASS, desktop and mobile Chromium 2/2. Final marker `DARDO_P0E_OFFLINE_PASS`; browser data synthetic, execution disabled. This is not an on-chain replay, actual wallet test, sustained uptime/throughput benchmark or independent security review. Historical R4A local compiled-program evidence is linked in the submission draft; the native toolchain and artifacts must match the exact checkpoint to reproduce it.

The private live pilot requires original authorized custody, current governance, a bounded lease, an allowlisted owner, valid RPC and a private origin. Do not expose the owner runtime or run private activation scripts as a public reproduction step.

## Recording safety and acceptance

- Do not show API keys, wallet recovery phrases, custody files, private URLs, operational environment variables or full logs that may contain them.
- Distinguish public Alpha simulation, local SVM tests and actual Devnet evidence.
- Verify the public demo and video accessibility in a logged-out browser.
- A new Beta transaction is optional, not required to prove the already accepted four receipts. If one is needed, agree scope first and use existing safe shutdown/reconciliation procedure.
- Native candle history is still partial (last maintenance result 4, 9, 11 five-minute candles). Do not claim a complete chart history, hundreds of active markets, continuous 100x availability or Mainnet readiness.

Video not recorded; screenshots and final asset selection require owner review. The accepted offline browser screenshots are available in the owner's P0E temporary browser output (not live trading screenshots); use historical Beta assets for the Devnet portion. No new execution/deployment in this documentation checkpoint.
