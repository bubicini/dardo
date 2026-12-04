# Gate 5D-A — Private Helius HTTPS terminal

Approved baseline `74a31bff9f095fd10ad95cdce7debf290f9fc70d` on `review/gate5b-integration`. Application commit `2b3e4c892fc37b35957f7b539d5a618e0d8b791a`. Gate 5 stays open. [Prior signing checkpoint](gate-5c-s2.md)

## Owner-reported physical LP acceptance

The owner obtained the following Devnet receipts through Helius. The LP lifecycle passed independently with each provider. The UI reconciled owner shares and LP capital to zero after each withdrawal. All four receipts lacked Lighthouse.

| Wallet and action | Slot | Fee, lamports | CU | Observed outcome |
| --- | ---: | ---: | ---: | --- |
| [Solflare deposit](https://explorer.solana.com/tx/22kENtupks69B2Qx7E4XRUM3rvfdu54TH9g3xS3mZg9b5o6BpHg3GLv4vYMDvHFSVMrPwQwXEsiZ48bHPT2CuZRa?cluster=devnet) | 529237795 | 23,000 | 33,020 | Initialized the LP position and deposited. Wallet debit 50,558,600 lamports. 50,000,000 shares observed. |
| [Solflare withdrawal](https://explorer.solana.com/tx/3ZvFcf7BnrGfYsTZkdrFaZn8EmeH2661kAJu6qCLN9jkQsKivHW3EDoCr4EJkD9zkCno4ysbHziniESrMbrLNLyK?cluster=devnet) | 529239338 | 23,000 | 17,964 | Wallet net +49,977,000 lamports. |
| [Phantom deposit](https://explorer.solana.com/tx/5HcQ69LZJoKLmPfkGLH8iSM4FLLa54UFH8XAHoWVajKn97NWqkNZtqPus6HveecaP4KVwWAsTFUiiKsqQCHFGN86?cluster=devnet) | 529240225 | 5,000 | 17,228 | Deposited into the existing LP position. Wallet net −50,005,000 lamports. |
| [Phantom withdrawal](https://explorer.solana.com/tx/2WiwUd3aKaGJSx1gz738JDteAgFweHeDwJmbgRuUE7oRyZpNczHoxLfvYmfLEUUzSFMuik58yV6TtUrmXHBHnrkd?cluster=devnet) | 529240536 | 5,000 | 16,464 | Wallet net +49,995,000 lamports. |

The owner reported one record in the Helius history query preceding the Solflare deposit, with zero transactions in the slot window 529220284–529223000. The observation covers the reported query result and slot window only. Exact query parameters and account-level historical coverage were not provided. This gate submitted no Devnet transactions. Physical Lighthouse, margin, LONG, SHORT and sessions remain pending, as does Gate 5 consolidation.

## Transport and scope

The baseline read route preferred `HELIUS_FREE_API` over `HELIUS_API_KEY` and switched to the public RPC on any upstream exception. The browser sent financial RPC calls directly to Solana's public endpoint. The terminal now uses same-origin `/api/terminal`. GET supplies confirmed market/owner snapshots for both display and explicit finance revalidation. POST accepts only genesis, confirmed slot/blockhash, confirmed/finalized block height as applicable, exact supported rent sizes, scoped message fee and simulation, the exact Lighthouse account pair, scoped broadcast, single signature status and receipt lookup. The account and position scans run internally with the pinned market and owner margin filters. GET accepts a minimum confirmed context, and the server and client reject stale results.

Only the server reads `HELIUS_API_KEY`. Use the owner's existing Developer key there. `HELIUS_FREE_API` and `DEVNET_RPC_URL` cannot select the terminal's upstream. The destination is the fixed Helius Devnet HTTPS endpoint. It checks Devnet genesis with a short single-flight cache. Terminal failures stay on this upstream. The public RPC is used explicitly by the read-only benchmark. SDK builders remain unchanged. The localhost inspector, relay, keeper and standalone deployment tools retain their own settings. [Helius documentation](https://www.helius.dev/docs)

Both wallets still sign locally. The gateway parses canonical legacy packets, rebuilds the allowed instructions through the pinned SDK with the payer and market, and compares resolved instructions and privileges. Submission requires the owner signature, pinned Lighthouse deployment for guarded packets, exact fee recheck, fixed preflight options and the unchanged packet. The server neither signs nor modifies the packet. It forwards at most one submission of a given signature during its in-process retention window, including after an uncertain response. Provider retries, when requested by the existing `maxRetries: 2` setting, are for the same signed bytes. The browser retains the owner/provider epoch, expiry, both simulations, review consent, fee/debit and balance checks and the owner-scoped pending record. After broadcast or an ambiguous response, confirmation begins immediately. Reconciliation runs before the UI reports success. A former process may no longer know a receipt's fee after a restart, but the single-signature status and owner balance reconciliation still work.

Periodic snapshots run every 15 seconds while the page is visible. The terminal skips redundant refreshes while reviewing, and avoids refreshing a second snapshot during reconciliation. Unresolved sends get up to six short-interval checks before four-second recovery polling. State reads preserve position-scan bracketing while independent rent and account reads run concurrently. Recognized transient read failures permit at most two extra attempts with jitter, per-attempt timeout and a 6.5-second RPC budget. Simulations and sends get one gateway attempt. Invalid responses, cluster and identity failures, and custody or signature rejections fail closed.

## Private operation and budget

`DARDO_PRIVATE_RPC=1` is an explicit server-only opt-in. The gateway is disabled by default and on Vercel. It accepts loopback origin or the active Codespace's expected HTTPS port-3000 origin, with same-origin browser headers and an exact POST Origin. Origin headers are browser request controls. They do not authenticate non-browser clients. Run on a loopback-bound server or behind a **Private** GitHub Codespaces forwarded port that requires platform authentication. This private port is the access control boundary. Cloud tests inject a local upstream fixture. No new authentication service or secret was introduced. Public or multi-instance exposure remains blocked pending distributed auth and quotas. [Codespaces security](https://docs.github.com/en/codespaces/reference/security-in-github-codespaces) · [Private forwarded ports](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

Each process admits at most six simultaneous route requests and sixteen admissions per one-second window. POST is limited to one 4 KiB JSON request, and upstream bodies to 850 kB. The outbound bucket sustains eight requests per second with a twelve-request burst. The weighted bucket refills two conservative credits per second with a 120-credit burst. Owner-position scans sustain one per second with a burst of three. Application sends are spaced at least two seconds apart. Costs count ordinary RPC at one unit and scans, historical signature lookup and receipts at ten. These are local budgets, not globally enforced billing limits. Never expose the private gateway publicly or assume the Developer plan prevents overages.

The published Developer allowance is 10 million monthly credits, 50 RPC requests per second, and 5 sends per second, subject to method limits. A normal owner snapshot consumes approximately 13 weighted credits plus its share of genesis checks. At one snapshot per 15 seconds it costs about 52 units per active minute. An indicative operator with 20 visible minutes and five reviewed transactions daily at 80 units each uses about 43,200 units in 30 days, before transient failures and extended confirmation. The configured refill is at most about 5.18 million weighted units per uninterrupted 30-day process plus bursts. This leaves room on the reported plan for external relay, keeper and other traffic, without guaranteeing project-wide headroom. Start with one active operator until Codespaces measurements are available. No overage, add-on or external quota service was enabled. [Helius pricing](https://www.helius.dev/pricing) · [Helius credit costs](https://www.helius.dev/docs/billing/credits)

## Local verification

```sh
pnpm -r typecheck
pnpm build:web
pnpm test:terminal-rpc
pnpm test:math
DARDO_LIGHTHOUSE_ELF=/tmp/dardo-lighthouse-devnet.so pnpm test:browser --workers=2
```

Typecheck and production compilation passed. All eight gateway/transport tests and all 161 math and signing regression cases passed. The focused browser run passed eight cases. The final full Playwright suite passed 30 cases with the pinned Lighthouse ELF, including both complete local wallet lifecycles and the localhost inspector. The initial full run exposed a delayed first snapshot when a provider changed during signing or a read. Each new wallet epoch now takes its first snapshot even while the previous review unwinds. Both provider directions and the explicit interrupted-read case passed. Local production HTTP smoke rejected cross-origin, malformed, oversized and unknown requests. The client bundle contained no Helius endpoint, key name or test credential marker. All 18 R07 preview comparisons had no pixels exceeding the prescribed RGB tolerance. The native Agave Cloud probe was left at its prior `io_uring_supported()` blocker.

## Measurements and private Codespaces validation

Enable `DARDO_RPC_METRICS=1` for aggregate server RPC counts and error categories. The browser opt-in `?rpc-metrics=1` captures initial snapshots, preparation, unsigned simulation, wallet dwell, wire validation, signed simulation, broadcast, confirmation, reconciliation and signed-to-final elapsed time. Recent successful samples are bounded. p50 and p95 are reported once a category has at least 20 successful samples. Both streams exclude RPC URLs, owner addresses, signatures and raw packets. They are local diagnostics and do not transmit telemetry to a third party.

The read-only benchmark attempts 20 samples per equivalent method per provider after checking both genesis hashes. It makes at most 61 requests per provider and never simulates or sends. Cloud reported `BLOCKED: HELIUS_API_KEY is not configured for the read-only benchmark.` No production latency is inferred from fixtures.

In the existing private Codespace on the updated review branch, use the existing `HELIUS_API_KEY` environment binding or private `.env` and run the read-only comparison:

```sh
NODE_USE_ENV_PROXY=1 node --env-file-if-exists=.env scripts/benchmark-terminal-rpc.mjs
```

Share only its JSON timing and error summary. To start the terminal for an HTTPS read smoke, set the server environment `DARDO_PRIVATE_RPC=1` and use the same existing Developer key. Run `pnpm dev --hostname 127.0.0.1 --port 3000` on the private forwarded port. Open `/#vaults` and connect personally if testing an owner snapshot. This checkpoint does not require a new Devnet write.

## Deferred work

- LaserStream WSS for account and transaction updates, hosting-compatible server streaming and Devnet gRPC evaluation.
- Mainnet Sender, separately authorized tips and costs, plus relay/keeper tuning. [LaserStream WebSockets](https://www.helius.dev/blog/laserstream-websockets)
- Vaults stays R07 in this gate. The next UX pass should use one compact high-density LP form with Deposit/Withdraw tabs. Enter SOL amounts, calculate exact SOL/share conversion with integer arithmetic and current vault value, and offer discreet 25%, 50%, 75% and MAX buttons. MAX withdraws every eligible share. Keep the layout free of sliders, oversized buttons and repeated blocks. Clear inputs after confirmed success. Information and success notifications expire after 10 seconds. Pending and uncertain states remain visible through reconciliation, and receipts remain accessible afterward.
