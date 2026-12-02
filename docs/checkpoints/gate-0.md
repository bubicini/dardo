# Gate 0 — 2 de diciembre de 2026

**Resultado local: PASS.** Se verificaron e incorporaron los ocho adjuntos.
El commit que contiene este archivo es el checkpoint `gate-0`.
El binario SBF del probe tiene SHA-256
`76e29dd0f4de9a2a4ee57c6db25f901054565ae0becb2245879a1df6600a2081`.

| Verificación | Resultado |
|---|---|
| `pnpm setup:check` | PASS, versiones fijadas en TOOLCHAIN.md |
| `CI=true pnpm install --frozen-lockfile` | PASS |
| `pnpm verify` | PASS, 11 Python, SBF e IDL, 1 LiteSVM, TypeScript, Next.js y 1 Playwright |
| `pnpm audit --prod --audit-level high` | PASS tras fijar PostCSS 8.5.34 |
| Prueba de programa | LiteSVM creó la PDA, escribió el contador y rechazó una firma ajena sin cambiar el estado |
| Devnet público | PASS leyendo genesis. FAIL solicitando 0.01 SOL al RPC oficial, HTTP 410 |
| Integraciones | GitHub y Vercel autenticados. MCP responde a initialize y tools/list. Helius requiere clave |
| CI remoto y publicación | NOT RUN. El flujo CI está versionado y su comando de verificación pasó en Cloud |

Se usó el scaffold propio de Anchor y Next.js. La revisión de Percolator y
derivados aportó patrones de referencia, sin importar código de aplicaciones.
El probe es temporal y no habilita operaciones financieras. El bloqueo del faucet
se difiere al Gate 4 con LiteSVM como respaldo de desarrollo. El Gate 1 puede
avanzar con archivos locales. Presupuesto adicional utilizado: $0 USD.
El usuario puede contrastar este checkpoint con el medidor de cuota de Codex.
