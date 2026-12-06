# Dardo Alpha — hackathon delivery branch

The original protocol and operational work remain intact on `review/hybrid-clearing` (f996c1023865ab5c1faddc93199cab7175c016df); `main` is frozen. This branch is for a public interactive **simulation**, not a production or public Devnet trading release.

## Run the Alpha
```bash
corepack pnpm --filter @adaptive-perps/web dev --hostname 127.0.0.1
```
Open http://127.0.0.1:3000. The root defaults to the Alpha in this release branch. `/preview` retains the previous design preview. Setting `DARDO_HACKATHON_ALPHA=0` restores the existing live-shell selection; do not set that on a public Alpha deployment or attach operational secrets.

The Alpha requires no Helius credentials, wallet, native SVM runtime, keys, or SOL. Open a Long or Short, move the scenario price, close or trigger automatic KO / CAP, inspect history and the virtual vault. The 2 SOL virtual balance resets on reload. Prices are historical reference seeds from the documented source review/activation logs; chart history and all subsequent steps are synthetic. No current price, liquidity, ranking, or market eligibility is claimed. Example limits: 100×, 0.01 SOL minimum margin, 5 SOL maximum notional per position, 0.4 SOL maximum profit reserve per position. The browser ledger applies the existing SDK quote implementation to these illustrative terms; it is not a chain runtime. No real wallet or real transactions.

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
