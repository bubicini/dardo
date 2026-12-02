# Execution plan — V2 Codex

Source of truth: `MASTER_PROMPT_V2_CODEX.md`, especially sections 10–16. This file tracks execution, not a different specification. Update status/evidence as work proceeds. The Python reference is a partial baseline. Gate status follows executed acceptance checks.

| Gate | Target | Deliverable | Status | Evidence |
|---|---|---|---|---|
| 0 | Dec 2 | Pinned scaffold + minimal SBF/LiteSVM test + OSS decision | PASS (local) | [Checkpoint](docs/checkpoints/gate-0.md) |
| 1 | Dec 2 | Financial spec, pure Rust math, golden vectors | PASS | [Checkpoint](docs/checkpoints/gate-1.md) |
| 2 | Dec 3 | Native SOL vaults + atomic open/close/settlement vertical | IN PROGRESS | [Config and market proposals](docs/checkpoints/gate-2-progress.md) |
| 3 | Dec 4 | Oracle/risk/session/keeper + adversarial tests | NOT RUN | — |
| 4 | Dec 5 | Devnet smoke + PumpSwap adapter if verified | NOT RUN | — |
| 5 | Dec 6 | Polished terminal + feature freeze | NOT RUN | — |
| 6 | Dec 7 | Reproducible release, video, docs and submission packet | NOT RUN | — |
| 7 | Dec 8, 12:00 Monterrey target | Authorized submission and confirmation | NOT RUN | — |

Critical path: Gate 0 → math → on-chain core → safe risk/oracle → SDK integration → deploy/smoke → release → submission. UI shell/docs may progress independently. No feature may be enabled before its dependencies pass. Detailed per-gate checklists, acceptance criteria and contingency cuts are in master §14.

## Next concrete action
Implement Gate 2 native SOL vaults and atomic trading. Use the verified local config and market proposal as the entry point.

## Decision log
Record ADRs in `docs/DECISIONS.md`. No economic redesign approved beyond V2. Name pending. P0 maintenance = zero until an index is implemented and validated; no bilateral funding. Live single-source leverage cap 10x; 100x experimental fixtures/eligible sources only. LP shares flat-state only. Mark-at-settlement, not continuous first-touch.
