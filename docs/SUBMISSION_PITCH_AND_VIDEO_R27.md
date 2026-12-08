# Dardo — submission narrative and production brief (R27 draft)

## Positioning
**Trade the wildest markets on Solana. Up to 100× leverage. Adaptive risk.**
Dardo is a perpetuals protocol built for Solana's long-tail assets, combining adaptive leverage, a hybrid liquidity engine and native price, data and execution infrastructure.
Do not claim first/only/no competitor unless independently verified. Up to 100× is conditional; no guaranteed leverage, payouts, market admission or returns.

## Submission copy
Dardo is built for traders who want more ways to express conviction on Solana's most volatile markets. We bring long-tail perpetuals into one terminal with long and short exposure up to 100×, within market and funded risk limits. Instead of requiring each market to bootstrap an independent deep derivatives book, Dardo's V4 hybrid liquidity engine uses shared native SOL backing, isolated position margin, per-position payout reservations and market/aggregate exposure limits. We developed a Solana program, risk engine, authenticated oracle with 30s/300s TWAP, native receipt-to-OHLCV indexer, wallet-first execution gateway and keeper with bounded attempts and reconciliation. The public Alpha demonstrates the trading and pool experience using virtual SOL; the private Devnet pilot finalized 100× long and short open/close cycles. Four verified trading transactions to date and 93 prior Beta offline checks are documented separately. We are actively working toward a restricted Mainnet rollout, with sustained protection, capital commitments and independent security/economic review preceding launch. Built during the hackathon with Rust/Anchor, Solana CLI/Agave, LiteSVM, Helius RPC/WSS, React/Next.js/TypeScript, Lightweight Charts, SQLite, Supabase, Vercel, GitHub/Codespaces and Playwright; wallet testing with Phantom and Solflare. Disclose reused OSS and references in README; no endorsement implied.

## Pitch deck (6 slides, English)
1. Trade the wildest markets on Solana. / Up to 100×. Adaptive risk. (Dardo logo, one product shot.)
2. Volatility is everywhere. Access isn't. / Spot markets offer exposure in one direction; long-tail perps face thin liquidity, volatile pricing and fragmented infrastructure. Show real discovery, no unsupported competitor claims.
3. One terminal. Both directions. / Discover → choose margin and leverage → Long or Short → review → monitor/close. Public Alpha uses virtual SOL; private Devnet demonstrated wallet-first signing.
4. The engine behind every trade. / Hybrid Liquidity Engine: shared native SOL capital, isolated margin, reserved obligations, per-market and aggregate caps. Adaptive leverage gates by eligible prices, depth, volatility, exposure and funded capacity. On-chain settlement.
5. Built beyond the interface. / Independent Dardo-authored oracle, keeper, native indexer and gateway; Solana receipts and Helius transport, not independent price sources claimed. 30s/300s TWAP, stale fencing, receipt reconciliation, SQLite OHLCV. 100× pilot, four verified Devnet trading transactions to date, 93 prior offline Beta checks. No sustained Mainnet claim.
6. Built for Solana. Building toward Mainnet. / Capital commitments, operational hardening, coverage, audit, restricted rollout. CTA: Try Dardo Alpha. No artificial traction.

## Video A — product film (45 seconds, 1920×1080, 30 fps)
No voice required; original/licensed electronic sound and timed typography. Apple-like restraint and pump.fun-like energy without copying assets. Dardo green #00FF8D, Obsidian #060607, Off White #F5F5F5. All UI shots from approved Alpha, not fabricated live market data. Keep a legible "Alpha · Virtual SOL" overlay during trading.
00–05 Logo particles settle into dart; "Trade the wildest markets on Solana."
05–11 Macro of Markets; "Discover the long tail." Real token images only.
11–18 Terminal reveal, chart, timeframes; "Long. Short. Your conviction."
18–25 Leverage slider, review and open; "Up to 100×." Then "Subject to market & funded risk limits."
25–32 PnL tracking, close and toast; "One terminal. Both directions."
32–39 Pool reserve animation; "Adaptive risk. Shared liquidity."
39–45 Dart mark and title; "Dardo Alpha." / "Built on Solana. Building toward Mainnet." CTA "Try Alpha".
No fake fills, profit promises, fictitious counts, exaggerated speed, simulated footage labeled as Devnet, or third-party branding copied.

## Video B — technical walkthrough (target 3:00–3:20, 1920×1080, 30 fps)
English spoken narration, English captions exactly matching final recording; export clean MP4, burned-in-caption MP4 and SRT. Read with controlled confidence (~135–150 wpm); rehearse and time after recording. Actual Alpha screen capture protagonist. Historical Devnet receipts separately labeled. Use diagrams only to explain actual mechanisms; planned maker/RFQ, funding and token contributions explicitly roadmap.

00–18 | Hero & opportunity
"Solana's long tail moves fast. But giving traders leveraged exposure to those assets requires more than a trading interface. Dardo is a perpetuals protocol designed for these markets, with up to one hundred times leverage, subject to market and funded risk limits."
18–48 | Actual Alpha trading footage
"This is Dardo Alpha. Discover reference markets, choose a token, set your margin and leverage, and take either direction. The terminal shows entry, estimated liquidation, position exposure and fees. Open, track and close a position, with persistent history and settlement notifications. Alpha uses virtual SOL and synthetic chart history, so anyone can try the workflow without risking capital."
48–80 | Hybrid liquidity and adaptive risk
"Under the interface is our hybrid liquidity engine. Native SOL backing is shared across eligible markets, while position margin and payout obligations are accounted for separately. Before a trade opens, the program checks the market policy, projected exposure and funded capacity, and reserves the maximum permitted profit. Leverage is conditional on risk, not a blanket setting. At settlement, the program accounts for fees and realized PnL, then releases the reserve."
80–109 | Oracle & indexer
"We built our own authenticated oracle and native indexer. The oracle orders price observations, computes thirty-second and three-hundred-second time-weighted averages, and checks freshness and divergence before execution. The indexer decodes supported Solana pool swaps from receipts, deduplicates and persists events, and aggregates OHLCV with explicit coverage gaps. Helius provides RPC and WebSocket transport; Dardo implements the protocol-specific data and risk logic."
109–137 | Gateway & keeper
"Our wallet-first gateway prepares and checks transactions for review, validates signed messages and reconciles uncertain submissions. The keeper rechecks the authenticated price and position state, simulates eligible protection transactions, and reconciles receipts without blindly resending. The on-chain program enforces margin, reserves and settlement. Keeper liquidation and restart recovery were tested in LiteSVM."
137–163 | Devnet proof
"In our private Solana Devnet pilot, we opened and manually closed both a long and a short at one hundred times leverage. Four documented user trading transactions were finalized, and final reconciliation showed no remaining positions or locked reserves. A separate Beta checkpoint passed ninety-three offline tests, plus type checking and production build. These are development results, not Mainnet or uptime guarantees."
163–190 | Pool, roadmap, CTA
"Dardo Alpha also lets you explore liquidity provision and community contribution previews. Maker routing, dynamic funding and token-specific capital are planned. We are actively working toward Mainnet, including sustained oracle and keeper operation, deeper native history, committed capital and independent security and economic review. Dardo is built to make the long tail tradable, with risk designed into every position. Try Dardo Alpha."

## Codex execution brief
Only after final R27 acceptance. Create separate video workspace, never modify Dardo frontend/engine. First inspect local availability of ffmpeg, Node, Chromium, existing video tools (prefer Remotion if already installed or approved, otherwise HTML/CSS/SVG animation + frame rendering + ffmpeg); avoid unapproved paid services, installs or downloads. Mac 8 GB RAM: 1080p30, bounded concurrency 1–2; use short draft render at 720p then final renders, incremental per-scene output and concatenate. Capture source clips clean 1920×1080 or nearest native size; avoid private keys, emails, dashboards, RPC secrets and browser personal data. Use existing vector logo and brand assets; obtain music/voice license; original audio or royalty-free with attribution. Do not fabricate screenshots or transaction receipts. Narration use owner recording or approved licensed English TTS; no impersonation. Align captions to actual final audio and proofread names, 100×, TWAP, OHLCV. Deliver master MP4s (H.264/AAC), subtitles SRT, editable source, thumbnails, asset licenses, verification checklist. Prioritize technical film if deadline tight. Exact commit, receipt links and claims review before export. No publication/upload or Mainnet actions without owner authorization.

## Submission gates
R27 full offline suite and visual acceptance → explicit freeze → production release and anonymous smoke → finalize pitch/evidence/README and privacy check → record and render → upload accessible links and submit. Main track only, no pm-AMM. Internal target 12:00 MX Dec 8; official close 15:00 MX. Verify project form and link accessibility.
