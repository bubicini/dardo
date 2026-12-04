# Gate 5 · Terminal UX and reliability

Candidate base `0f129a8a381f501b32f2e27a523288ef2f360652`. The compact controls and styling were selectively adapted from `8000578ee976ffa8d236b20cc26cdc123026242e`. The original execution policy remains in force. Trade consent expires after 60 seconds. Pre-sign refresh can update the oracle sequence and the 128-slot deadline within the reviewed limits. The signed message is immutable and allows at most three oracle publications. Both simulations, scoped rereads, owner and signature checks, Lighthouse, fee bounds, pending locks and receipt reconciliation remain active.

## Terminal and availability

- Trade review keeps side, leverage, amount, signed entry or payout, applicable wallet funding, fee ceiling and maximum debit visible. Account rents, raw LP shares and technical details are available from **Review details**. Displayed signed limits keep their full precision. Closing shows the position size and margin from the verified position.
- Vaults uses one SOL input for the selected liquidity action. Withdrawal presets use integer shares. The review shows the exact minimum payout and the advanced section shows the exact shares. MAX includes the full remaining shares. The pool lock and transaction rechecks still apply.
- Failed snapshots preserve the last verified display in the current wallet epoch, labeled with the last verification time. Opening, closing and custody are disabled during an outage. A verification-age guard covers stalled reads. Polls recover automatically with bounded delays and recheck on connectivity and visibility events. Wallet changes clear the prior snapshot. Before a new owner read completes, the UI explicitly shows that positions are unverified.
- History shows up to 20 confirmations the terminal reconciled for that owner on this browser. It survives reloads and is independent of notifications. Each entry links to the Devnet receipt. It is scoped to the selected wallet account and does not backfill chain-wide activity.
- Unavailable candles occupy one concise panel with the observed depth available on demand. Mobile positions show all fields without requiring horizontal scrolling. No chart data was fabricated.

## Private diagnostics

Enable only in the existing private gateway environment with `DARDO_RPC_METRICS=1` and an independent, securely generated `DARDO_DIAGNOSTICS_TOKEN` of 32–128 URL-safe characters. The configured Codespaces port must remain private. The server stores only bounded operation labels, categories, timing or observation age, and timestamps. Upstream attempt categories differentiate 429, 503, timeout, invalid response and the local RPC budget. Snapshot failures, signed simulation failures and gateway validation are separate. With `?rpc-metrics=1`, the browser can add an allowlisted failure hint for stages such as `signed-owner`, `signed-fee`, `signed-terms`, `lighthouse` and `final-slot`. These hints are explicitly `client-unverified` and cannot set the server result or influence execution.

The process retains up to 160 events for up to 15 minutes. The hint endpoint accepts at most 24 requests per minute per process with a 256-byte body limit. Reads require the private ingress policy and a constant-time bearer check, with a two-second interval per process. No keys, wallet addresses, signatures, signed bytes, RPC URLs, provider bodies, headers or client-supplied text enter this buffer. There is no external persistence. Query it from the owner terminal on the existing loopback port without printing the bearer token. Use the port of the private gateway if it differs from 3000.

```bash
{
  printf 'header = "Authorization: Bearer %s"\n' "$DARDO_DIAGNOSTICS_TOKEN"
  printf 'header = "Sec-Fetch-Site: same-origin"\n'
} | curl --config - --fail --silent --show-error 'http://127.0.0.1:3000/api/terminal?diagnostics=1'
```

The reported first physical close failure was captured only as a generic signed-stage rejection. Its cause remains unknown. A focused local test reproduced a 503 during the scoped owner read after a valid signature and signed simulation. The browser identified `signed-owner` / `rpc-unavailable`, retained the open position and sent nothing. A separate case confirmed that normal polling preserves the position, blocks actions and restores them when the gateway recovers.

## Physical Solflare round trip · read-only reconciliation

Finalized Devnet receipts were decoded and both transaction signatures were verified. The opening and closing refer to the same owner, position and nonce. Each paid 23,000 lamports of network fees and 1,200 lamports of protocol fees. The signed sequence advanced by one at open and two at close. The receipt lookup and account reconciliation performed reads only.

| Operation | Finalized slot | Observed result | Receipt |
| --- | ---: | --- | --- |
| LONG 2×, 1,000,000 lamports margin | 529305923 | Entry `0.000315293821654887 SOL`, exactly the signed maximum | [Devnet open](https://explorer.solana.com/tx/2KD3kKGZW7UTiJMLASEnH4dZqe5Covj41Zh9w68fqSmYEHRCBjdW9B2GNAreWU9jwdEFNyH42WFcwC5xRA17ZFeC?cluster=devnet) |
| Voluntary close | 529306631 | Payout 998,002 lamports, exactly the signed minimum. PnL −798 lamports | [Devnet close](https://explorer.solana.com/tx/3bupU54PRf6GTFE65qVi2MjyQNz64gbdttbAAFqmB1svGvvra5GxBL96gfHpYeGcNxSBFGfUY8vjX29ZkQKBVoET?cluster=devnet) |

At finalized slot `529311047`, the position account was closed, free margin was 49,996,802 lamports and locked margin was zero. The successful opening's decoded limit matches its executed entry. The earlier screenshot showing `0.000315293780940957 SOL` therefore depicts a different limit from the successful signed packet. These receipts verify the funded Solflare round trip. The physical Phantom, SHORT and automatic funding acceptance cases remain open.

## Verification and screenshots

- `pnpm -r typecheck` and `pnpm build:web` passed.
- `pnpm test:terminal-rpc` passed 12 tests, including private diagnostics validation and the canonical funded transaction compositions. `node --test tests/fixtures/signing.test.mjs tests/fixtures/terminal.test.mjs` passed 117 tests. A loopback HTTP smoke checked bearer and same-origin restrictions, rejection of raw input and successful retrieval of an allowlisted hint with a fixture token.
- Playwright passed 37 tests in the five selected specs below. Both wallet fixtures used the candidate SBF and the verified Lighthouse ELF with SHA-256 `a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb`. The selected tests cover exact signed wire and refreshed quotes, fee and instance limits, delayed or rejected wallets, guarded trading, stale reads, same-owner recovery and account changes, pending reconciliation, SOL and LP operations, and R07 visual and keyboard checks.

```bash
DARDO_LIGHTHOUSE_ELF=/path/to/verified-lighthouse.so \
  pnpm exec playwright test ux-reliability.spec.cjs execution-latency.spec.cjs \
  terminal.spec.cjs gate5c.spec.cjs r07.spec.cjs --workers=3
```

Screenshots use local test data. Both review sizes were checked for viewport containment and no internal scrolling with details closed.

| Surface | Desktop · 1440 × 900 | Mobile · 390 × 844 |
| --- | --- | --- |
| Opening review | [Desktop](gate5-ux-media/review-open-1440.png) | [Mobile](gate5-ux-media/review-open-390.png) |
| Closing review | [Desktop](gate5-ux-media/review-close-1440.png) | [Mobile](gate5-ux-media/review-close-390.png) |
| Open position during an outage | [Desktop](gate5-ux-media/stale-position-1440.png) | [Mobile](gate5-ux-media/stale-position-390.png) |
| Vaults | [Desktop](gate5-ux-media/vaults-1440.png) | [Mobile](gate5-ux-media/vaults-390.png) |
