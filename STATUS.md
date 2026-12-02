# Development status

- Fecha: 2 dic. 2026, hora de Ciudad de México.
- Proyecto: Dardo. Slug técnico `adaptive-perps`.
- Gate 0: PASS local. Evidencia y versiones en [checkpoint](docs/checkpoints/gate-0.md) y [toolchain](docs/TOOLCHAIN.md).
- Gate 1: PASS. `pnpm verify` pasó. [Checkpoint](docs/checkpoints/gate-1.md) e [invariantes](docs/INVARIANTS.md).
- Repositorio: Git local en `/workspace/adaptive-perps`. Tags `gate-0`, `gate-1`, `gate-2` `gate-3a`, `gate-3b-core` y `gate-3b`; remoto privado bubicini/dardo.
- Gate 2: PASS local. `pnpm verify` pasó con Anchor SBF, LiteSVM, Agave, lectura confirmada en la UI y Playwright. [Checkpoint](docs/checkpoints/gate-2.md).
- Gate 3A: PASS local. Replay determinista, SDK y keeper integrados en LiteSVM y Agave. [Checkpoint](docs/checkpoints/gate-3a.md).
- Gate 3B: PASS local. Oráculo y riesgo autenticados, sesiones revocables, keeper y revocación desde UI verificados. `pnpm verify` PASS. [Checkpoint](docs/checkpoints/gate-3b.md).
- Gate 4: NOT RUN. Pausa para revisar resultados y cuota. Quedan validación de fuentes y adaptadores externos, despliegue y smoke de Devnet.
- Devnet público: RPC de lectura PASS, faucet HTTP 410. Despliegue y smoke NOT RUN.
- Helius: integración externa pospuesta, no bloqueante para desarrollo local. Sin comprobaciones en Gate 3. OrbitFlare pendiente de entitlement. Vercel autenticado, proyecto y hosting pendientes de selección y autorización.
- Deadline interno: 8 dic., 12:00 Monterrey. Cierre oficial en la especificación: 15:00 Monterrey.
