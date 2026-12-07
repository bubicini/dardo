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


## S1 — Recording-ready edit (target 2:00; timings are editorial)

Use landscape 16:9, 1080p if the Mac handles it smoothly, otherwise 720p. Use native screen recording (macOS Shift-Command-5) and hide browser toolbars, tabs, bookmarks, notifications and account identifiers as practical. Keep the Dardo interface legible, don't enlarge leverage at the expense of context, and don't show an invented gain or chart. Use Obsidian #060607, Dardo Green #00FF8D and Off White #F5F5F5 on editorial title cards; no purple. Keep labels on screen for the entire relevant segment.

| Time | Shot / action | On-screen label |
|---|---|---|
| 00:00–00:08 | Landing, Dardo wordmark and tagline | DARDO / TRADE THE LONG TAIL |
| 00:08–00:22 | Enter terminal, open market picker, select an available market | PUBLIC ALPHA · SIMULATION |
| 00:22–00:43 | Choose virtual margin and leverage, demonstrate Long and simulated close; show the terminal receipt/history if available | VIRTUAL SOL · NO REAL TRADE |
| 00:43–01:08 | Authentic prior CLAUDIA Devnet position screenshots and four Explorer links; no reenactment | PRIVATE DEVNET PILOT · TEST SOL / 100x / 0.05 SOL MARGIN / 5 SOL NOTIONAL |
| 01:08–01:35 | Simple architecture: pools/RPC -> publisher and indexer; publisher -> price feed/risk engine; wallet/gateway -> on-chain settlement; keeper -> eligible protection | ON-CHAIN RISK / NATIVE DATA / WALLET-FIRST |
| 01:35–01:50 | Acceptance summary, only the verified numbers | 91 TECHNICAL + 2 BROWSER TESTS PASSED / OFFLINE |
| 01:50–02:00 | Logo and demo address | DARDO / dardo-alpha.vercel.app |

### English voiceover (record against actual cuts)

Memecoin traders can access an enormous range of spot markets, but leveraged markets for the long tail are often missing. We built Dardo to address that gap.

Dardo brings long and short exposure into a single, wallet-first trading terminal. Try this public Alpha without connecting a wallet. Here, we select a market, set virtual collateral and leverage, and open and close a simulated position.

The protocol is more than an interface. In our private Solana Devnet pilot, we opened and manually closed both a long and a short on CLAUDIA at one hundred times leverage. Each used zero point zero five test SOL margin, for five SOL of notional exposure. All four user transactions finalized successfully according to our reconciliation.

Dardo combines native SOL accounting and on-chain settlement with authenticated price observations, a risk engine, a keeper and our own blockchain receipt indexer. The protocol checks market conditions and funded capacity before admitting new exposure. Helius powers RPC access, and Solflare was used for the Devnet trading cycles.

Our optimized Beta passed ninety-one technical tests and two browser tests offline, together with TypeScript checks and a production build. We're demonstrating a bounded Devnet prototype, not an audited Mainnet exchange.

Dardo. Trade the long tail. Explore the public Alpha today.

### Asset checklist and fallback

- Record public Alpha only after a logged-out/Incognito smoke check. Vercel metadata READY at exact Alpha2115df3; anonymous render not independently verified by assistant. If unavailable, preserve deployment and report exact error, don't change protection blindly.
- Gather actual historical Beta screenshots already captured by owner; use the four public receipt links separately. If screenshots are unavailable, substitute an evidence card explicitly labeled historical reconciliation, not an imitation of a live terminal. Do not infer short receipt instruction order or profit from wallet balance.
- Use local accepted P0E result summary, not full terminal logs or private filesystem paths. Browser fixtures are synthetic; label any offline screen accordingly.
- No new beta trading session required. Do not film API keys, approvals, private URLs or custody material.
- Before submit: check video playback in Incognito, captions/labels, final demo URL, the actual form and required fields. Owner retains publication and submission control.

This is a proposed edit, not a recorded video. Source checkpoints are frozen; only documentation was changed.
