# Gate 5A R07 frontend review

The review branch starts at `8aa8f84160bcc5fd49c44904c6c1bce74e7eebcd`. Both source hashes matched `docs/GATE5A_R07.md`.

| Source | SHA-256 |
| --- | --- |
| `DARDO_UI_REVISION_07.zip` | `1aa825bce7e8550f882cceb6171b3036f9e9179b6b6f57364901eed1667d9c54` |
| `dardo-ui-v7/prototype.html` | `519e41abbf21004b1029774c1950cddf10073d8860136394d101ad72ffb60211` |

`apps/web/app/r07` contains the five views, reusable brand and layout components, terminal controls, and protocol diagrams. The styles retain the scoped reference cascade, including its media queries and overrides. The sample market and vault data, sample quotes and educational payoff are isolated in `preview/`. The preview has no wallet, RPC, or transaction dependency. The existing local inspector is still served at `/` with `DARDO_LOCAL_READS=1` and is also reachable at `/inspect`. Its original CSP applies at both entry points.

The approved wallet control opens a dialog explaining that wallet connection is unavailable. Quote review is explicitly labeled as a sample and cannot send a transaction. Vault actions are disabled with the approved explanatory copy. Keyboard market selection uses native buttons and returns focus to the trigger. The preview reproduces the approved design target and the sample leverage slider limits.

## Verification

| Check | Result |
| --- | --- |
| `pnpm build:web` | PASS. Next.js 15.5.29 production compilation, lint/type validation and route collection. |
| `pnpm -r typecheck` | PASS. Web and SDK. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:browser` | PASS. Five tests including all views at three viewports, fixed DPR-aware dots, reduced motion, keyboard and focus, sample quotes, independent chart axes, depth and local scaffold. |
| `tests/visual/compare-r07.py` | PASS. All 18 comparisons have matching dimensions and no pixel with an RGB channel delta greater than 8 in the same browser. |
| Original ZIP's `test_visual.py` | PASS against the verified HTML in Chromium. |
| `DARDO_LOCAL_READS=1` browser smoke | PASS on both inspector entry points. Verified the form, read-error path and nonce CSP. |
| Node regression subset | PASS, 62 tests from golden vectors, replay and live service unit tests excluding the deploy test file. |
| `pnpm verify` | BLOCKED after 12 passing Python reference tests because `cargo` is unavailable. The deploy preflight test also requires the unbuilt local SBF artifact. Validator integration and a wallet-signed revocation were not rerun. |

Run the visual comparison against a locally served production build with Python Playwright, Pillow and Chromium:

```sh
python tests/visual/compare-r07.py /path/to/dardo-ui-v7 http://localhost:3000 /path/to/evidence
```

The script compares both implementations with reduced motion in the same browser. It checks matching image dimensions and measures the percentage of pixels where any RGB channel differs by more than 8 on a scale of 0–255. The comparisons cover 1440×900, 1280×720 and 390×844. The screenshots from the ZIP are shown where available. Their animation phase and original capture environment are independent of the measured comparison. The source declares Inter with system fallbacks and includes no font file. Local Chromium resolved the sans-serif text to Liberation Sans and the mono text to DejaVu Sans Mono in these captures.

Gate 5B owns wallet and SDK integration, verified asset and market data, and live quotes and transactions. No changes to the contract, IDL, SDK, trading semantics or workflow configuration are part of this review.
