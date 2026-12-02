# Repository instructions — Dardo (technical slug: adaptive-perps)

- Before starting a task, read `MASTER_PROMPT_V2_CODEX.md` (normative), `PLAN_EJECUCION.md` and `STATUS.md`. Resume the first unblocked task on the critical path. Do not restart completed work.
- Product: bounded-payoff synthetic perpetual markets, isolated native SOL vaults, maximum-profit reservations, adaptive leverage, restricted session keys. Devnet/localnet only; Mainnet public reads only. Commercial name: Dardo. Do not replace the engine with Percolator or change economics without an ADR and explicit approval where needed.
- Preserve checked integer math, strict account authorization, reserve solvency, separate margin/LP/fees, and atomic settlement. Keep quotes and golden vectors consistent across Rust, Python and TypeScript BigInt. Do not bypass price or authority checks for demos.
- Reuse isolated OSS components only after license, pinned commit, compatibility and own tests. Record attribution. Total initial reuse spike ≤2h active work; no full upstream fork.
- Write and edit actual files; test changes; inspect diffs. Preserve user changes. Never expose secrets, spend funds, perform Mainnet writes or claim execution without observed evidence. Deployment/publication/submission require appropriate user authorization and access.
- Keep P0 working before P1/P2. Local replay is explicitly labeled; no fabricated live data. Failure of a critical invariant blocks release of affected flow.
- Update STATUS.md with real commands, PASS/FAIL/BLOCKED/NOT RUN, evidence, commit, remaining risk and next step. Update invariant and decision docs when relevant. Code and judge-facing docs in English; session report in Spanish.
- Deadline: Dec 8, 2026, 15:00 Monterrey (official 16:00 ET); internal submit target 12:00 Monterrey. Feature freeze Dec 6; no last-minute architecture or dependency changes.

## Autonomía y acción humana

- Ejecuta directamente todo el trabajo técnico autorizado y reversible. Usa archivos reales, ejecuta pruebas y resuelve errores antes de escalar. Continúa al siguiente Gate cuando se cumplan sus criterios. Si hay un bloqueo externo, avanza en tareas independientes autorizadas.
- Reserva el encabezado `ACCIÓN HUMANA REQUERIDA` para decisiones, credenciales, consentimiento o acceso que solo pueda proporcionar el usuario. Explica en español el motivo, los enlaces oficiales, los pasos, los permisos mínimos, los riesgos y el resultado esperado. Nunca pidas secretos por chat. Evita delegar instalación, comandos o verificaciones que puedas ejecutar.
- Conserva V2, presupuesto adicional de $0 USD y escrituras exclusivamente dentro de Devnet/localnet. Publicación, despliegue y envío externos requieren la autorización aplicable.

## Eficiencia de recursos y cuota

- Cuenta ChatGPT Plus, cuota semanal limitada, seis días y presupuesto adicional de $0 USD. Inicio en Medium y velocidad Standard. Objetivo orientativo del primer día ≤12% de la cuota semanal, comprobado manualmente por el usuario.
- Prioriza implementación y pruebas automatizadas sobre planes repetidos y revisiones manuales redundantes. Conserva los adjuntos y su estructura original. Usa AGENTS.md, STATUS.md y PLAN_EJECUCION.md para continuidad y consulta las secciones pertinentes del Master Prompt tras la lectura inicial.
- Reutiliza componentes ya implementados y validados. Evita refactorizaciones, subagentes y trabajo paralelo innecesarios. Mantén todas las pruebas e invariantes financieras y de seguridad.
- Comunica avances breves en español. Antes de una tarea que requiera High o Extra High, avisa y justifica la necesidad. Recomienda volver a Medium al concluir esa tarea crítica.
- Al cerrar cada Gate, registra un checkpoint verificable con pruebas y resultados. Envía un resumen breve para que el usuario pueda comprobar su cuota manualmente.
