# Execution plan — V2 Codex

Source of truth: `MASTER_PROMPT_V2_CODEX.md`, especially sections 10–16. This file tracks execution, not a different specification. Update status/evidence as work proceeds. The Python reference is a partial baseline. Gate status follows executed acceptance checks.

| Gate | Target | Deliverable | Status | Evidence |
|---|---|---|---|---|
| 0 | Dec 2 | Pinned scaffold + minimal SBF/LiteSVM test + OSS decision | PASS (local) | [Checkpoint](docs/checkpoints/gate-0.md) |
| 1 | Dec 2 | Financial spec, pure Rust math, golden vectors | PASS | [Checkpoint](docs/checkpoints/gate-1.md) |
| 2 | Dec 3 | Native SOL vaults + atomic open/close/settlement vertical | PASS (local) | [Checkpoint](docs/checkpoints/gate-2.md) |
| 3A | Dec 4 | Local replay, fixture oracle integration, keeper and SDK | PASS (local) | [Checkpoint](docs/checkpoints/gate-3a.md) |
| 3B | Dec 4 | Authenticated oracle, market initialization, risk, sessions and adversarial tests | PASS (local) | [Checkpoint](docs/checkpoints/gate-3b.md) |
| 4A | Dec 5 | Deployment custody and Codespaces RPC | VERIFIED BY OWNER | [Status](STATUS.md) |
| 4B | Dec 5 | PumpSwap adapter, relay, keeper and local integration | PASS (local and owner RPC check) | [Checkpoint](docs/checkpoints/gate-4b.md) and [status](STATUS.md) |
| 4C | Dec 5 | Eligible market, authorized Devnet deployment and smoke | PASS (Devnet smoke and consolidated CI) | [Checkpoint](docs/checkpoints/gate-4c.md) |
| 4D | Before Gate 5 integration | Liability-first isolated candidate, SDK, additive IDL and recovery | LOCAL PILOT VERIFIED. DEVNET UPGRADE PENDING. LIVE NO-GO | [Implementation and evidence](docs/GATE4D_IMPLEMENTATION.md) · [Market findings](docs/GATE4D_FINDINGS.md) |
| 5 | Dec 6 | Polished terminal + feature freeze | NOT RUN | — |
| 6 | Dec 7 | Reproducible release, video, docs and submission packet | NOT RUN | — |
| 7 | Dec 8, 12:00 Monterrey target | Authorized submission and confirmation | NOT RUN | — |

Critical path: Gate 0 → math → on-chain core → safe risk/oracle → SDK integration → deploy/smoke → release → submission. UI shell/docs may progress independently. No feature may be enabled before its dependencies pass. Detailed per-gate checklists, acceptance criteria and contingency cuts are in master §14.

## Gate 3 operating blocks

Gate 3A runs at Medium and integrates the existing local fixture market through
the SDK. Gate 3B requires explicit approval to switch to High. It owns
the authenticated oracle, non-experimental market initialization, breakers,
adaptive admission, delegated sessions and their adversarial tests. All
original Gate 3 acceptance criteria still apply to the combined gate.

## Next concrete action
Gate 4C PASS: owner smoke at slot 528942283, 34/34 live tests, full consolidated PR CI 47059012685 PASS. Merged at 4a234bb; exact tested tree matched. Hosted full verification now manual (0ff4ea4), all checks retained. No repeat smoke or deployment required. Review the Gate 4D replay candidate and the Devnet read-only preflight on review/gate4d-feasibility. Gate 4D live admission remains unchanged. Any Devnet upgrade or experimental budget allocation requires separate authorization. Gate 4C and the R07 design freeze remain the release baseline.

## Decision log
Record ADRs in `docs/DECISIONS.md`. No economic redesign approved beyond V2. Protocol name: Dardo. P0 maintenance = zero until an index is implemented and validated; no bilateral funding. Live single-source leverage cap 10x; 100x experimental fixtures/eligible sources only. LP shares flat-state only. Mark-at-settlement, not continuous first-touch.
