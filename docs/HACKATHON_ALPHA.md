# Dardo Alpha — hackathon delivery branch

The original protocol and operational work remain intact on `review/hybrid-clearing` (f996c1023865ab5c1faddc93199cab7175c016df); `main` is frozen. This branch is for a public interactive **simulation**, not a production or public Devnet trading release.

## Run the Alpha
```bash
corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1
```
Open http://127.0.0.1:3000. The root defaults to the Alpha in this release branch. `/preview` retains the previous design preview. Setting `DARDO_HACKATHON_ALPHA=0` restores the existing live-shell selection; do not set that on a public Alpha deployment or attach operational secrets.

The Alpha requires no Helius credentials, wallet, native SVM runtime, keys, or SOL. Open a Long or Short, move the scenario price, close or trigger automatic KO / CAP, inspect history and the virtual vault. The 2 SOL virtual balance resets on reload. Default scenario prices are historical reference seeds from documented source review/activation logs. Scenario candles and subsequent scenario steps are synthetic. The optional market reference view requests public third-party historical candles and a market snapshot; the snapshot can seed a new simulation, but updates cannot alter an open position. Reference provider observations are not authenticated execution prices or Dardo eligibility. Provider-reported liquidity and trending rank are labeled as such. Example limits: 100×, 0.01 SOL minimum margin, 5 SOL maximum notional per position, 0.4 SOL maximum profit reserve per position. The browser ledger applies the existing SDK quote implementation to these illustrative terms; it is not a chain runtime. No real wallet or real transactions.

## Evidence already available
- R4A: [exact tested revision](https://github.com/bubicini/dardo/commit/7e278ea311206d0eeac5f42b3bfcd2aeab106cf3), `DARDO_MULTIVENUE_OWNER_EXECUTION_PASS`: compiled program in LiteSVM, synthetic prices, Long/Short 100×, one owner signature each, four local sends/finalized receipts, keeper liquidation, restart reconciliation. Actual Devnet writes: zero.
- [Devnet program](https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet). Prior revision Gate 4C smoke: 5× opening and closing on Devnet, documented in STATUS. Current V4 real trading is not accepted.
- Historical seeds: CLAUDIA and mihao activation observations from Dec 5, STONK source-review candidate mark, NIO lower candidate mark bound, TROLL standard source observation (see STATUS, R3E–R3F and V4 activation). All illustrative replay anchors, not guaranteed execution quotes.

## Scope for submission
1. Public R07 Alpha, complete simulated lifecycle and clear disclosures.
2. Real market browsing and charts if a dependable read-only data source is available; label missing/stale data, never fabricate live data.
3. Verify exact focused browser and SDK tests; build and deploy the Alpha without private operational secrets.
4. Record actual technical evidence separately; optional bounded Devnet attempt only if compatible and time allows.
5. Prepare video, README, submission and links before Dec 8 noon Mexico time; target initial submission Dec 7.

No contract upgrade, policy renewal, custody migration, or production readiness claim for the Alpha. Keep Codespaces stopped unless needed for a previously accepted native artifact. No new funding.

## Focused acceptance
```bash
node --experimental-strip-types --test tests/fixtures/hackathon-alpha.test.mjs
corepack pnpm --filter @adaptive-perps/web typecheck
corepack pnpm --filter @adaptive-perps/web build
```
Browser test `tests/browser/hackathon-alpha.spec.cjs` is added, not yet run. Use the existing Playwright configuration after building; if Chromium is absent, use the already installed local browser or perform a manual lifecycle smoke. No need to repeat native gates.

## Alpha A2: public reference market discovery
Owner screenshot on Dec 6 ~13:27 MX accepted A1 actual browser demonstration at 1984d77: CLAUDIA LONG 100x settled CAP +0.394 SOL net, SHORT 100x KO -0.053 SOL net; starting2 SOL, ending2.341 SOL; user confirms automatic closure. This is browser SDK simulation, not Devnet and not proof of voluntary close in browser. No repeat of these cases required.
A2 adds keyless GeckoTerminal read-only trending Solana SOL-quoted pools (up to three pages, 60 unique mints maximum; no official Pump.fun ranking claim), selected DEX identifiers, reported liquidity >=10000 USD. Actual upstream availability not tested here; web fetch of provider endpoint was inaccessible. Catalog never asserts live market admission. Fixed-point quote seed, mint-keyed additional scenarios, no reseeding a market while its positions are open. Actual historical OHLC timestamped reference chart with interval selection, no synthetic fill of missing candles. Switch between reference history and scenario, clear mark separation; provider unavailable leaves original scenario markets intact. No Helius or signing. Next cache and CDN TTL reduce requests but no guaranteed provider freshness or uptime. Layout adjusted for desktop history tabs.
Node22.16.0 9/9 tests PASS (191.553797ms), strict standalone TS check for engine and normalizer PASS; exact local engine, normalizer, test hashes e3913b3c/30bd225e/2fccf0c0. Added mocked browser tests for reference chart, no reseed on open and unavailable provider; browser tests, Next full build and real API integration NOT run. Next local grouped typecheck/dev, check Markets references and selected history (report unavailable rather than invent), then isolated Vercel preview with no custody/Helius keys. No native gates or protocol changes.

## A3: public build isolation
Actual Mac Node22 browser acceptance at A2 052e395: GeckoTerminal returned 37 unique tokens / 3 of 3 pages, selected JIMMY; 100x scenario settled two CAP +0.394 SOL each and one KO -0.053 SOL; virtual balance2.735 SOL. Full Next typecheck passed. Actual historical chart not shown, voluntary close not observed. Public build config recognizes only *.alpha.ts(x) entrypoints: root, layout, two read-only reference GET APIs, middleware. Original private routes and code are preserved in the repository but not registered in this release build. Middleware denies all other API paths and non-GET/HEAD calls. No operational secrets needed. Vercel new isolated project, build verification pending. No claim of live trading.

## A3 deployment packaging correction
Vercel compiled 60571aa and typechecked successfully; packaging failed ENOENT route_client-reference-manifest.js for custom .alpha.ts route extensions. Standard Next entrypoints restored, private entrypoint source preserved under private-route/private-page filenames in same directories; original root preserved as page.previous.tsx with inspector import adjusted, middleware.private.ts preserved. Public root imports AlphaShell only, two read-only GET routes; no private endpoints registered. No protocol branch changes. Verify deployed route list and actual HTTP behavior before acceptance.

## A4 R07 visual restoration
Production Vercel A3 deployed a61d4ab, READY, root and catalog HTTP200 (37 markets), reference history 200 AVA candles on preview, checked private /api/terminal and /api/hybrid/balance and /inspect return404. Owner requests matching previously accepted R07 visual layout. A4 restores r07-live class, original market picker with all fetched catalog mints, one original Markets table (USD market cap, token price, volume/liquidity, provider pool age), native chart geometry and colors, OHLC, separate histogram, Log/Auto and 69-bar viewport, compact collapsed scenario controls. Explicit synthetic scenario sequence and simulated execution mark kept separate from historical SOL pool candles. Historical USD market cap unavailable without supply history; no fabricated conversion. Restores Vaults and Protocol original components and layout with Alpha-specific shared virtual capital, SDK-derived 0.05 SOL x100 payoff illustration, explicit admission and execution disclosures. No wallet/signature, no changes to engine or on-chain path. Existing original branches and A3 production retained until new build acceptance. New UI integration not tested in browser. GeckoTerminal discovery and charts replace market-data workload only, not authenticated execution or TWAP/keeper/risk policies; no change to oracle. Next verify Vercel preview build and browser visual acceptance.

A4B restores the validated compact HybridReviewTicket geometry with simulated margin and a continuous leverage slider, original R07 green/red Long/Short controls, three primary risk amounts and estimated liquidation, details collapsed, virtual balance and 10-second feedback. No private wallet/auth imports. Browser fixtures updated for single table, collapsed Test price and simulated mark ID; not executed. A4 build compiled/typechecked before A4B. Final preview validation pending.


## A5 final visual corrections
Owner screenshots Dec6 confirm voluntary AVA LONG and SHORT 100× simulated closes, net +0.0945 and +0.112884479 SOL, ending balance 2.207384479 SOL, no open exposure. A5 sorts actual reference market caps numerically descending (missing last, no FDV substitution), includes mint-specific provider image URLs from the existing catalog with HTTPS host allowlist and initials fallback, uses side colours in positions/history, and keeps one chart surface with stable layout across scenario/history. Reference and simulated data remain separate. Focused fixtures updated; browser and visual acceptance pending. No protocol changes.
