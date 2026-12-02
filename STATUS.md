# Development status

- Fecha: 2 dic. 2026, hora de Ciudad de México.
- Proyecto: Dardo. Slug técnico `adaptive-perps`.
- Gate 0: PASS local. Evidencia y versiones en [checkpoint](docs/checkpoints/gate-0.md) y [toolchain](docs/TOOLCHAIN.md).
- Gate 1: PASS. `pnpm verify` pasó. [Checkpoint](docs/checkpoints/gate-1.md) e [invariantes](docs/INVARIANTS.md).
- Repositorio: Git local en `/workspace/adaptive-perps`. Tags `gate-0`, `gate-1`, `gate-2` `gate-3a`, `gate-3b-core`, `gate-3b` y `gate-4b`; remoto privado bubicini/dardo.
- Gate 2: PASS local. `pnpm verify` pasó con Anchor SBF, LiteSVM, Agave, lectura confirmada en la UI y Playwright. [Checkpoint](docs/checkpoints/gate-2.md).
- Gate 3A: PASS local. Replay determinista, SDK y keeper integrados en LiteSVM y Agave. [Checkpoint](docs/checkpoints/gate-3a.md).
- Gate 3B: PASS local. Oráculo y riesgo autenticados, sesiones revocables, keeper y revocación desde UI verificados. `pnpm verify` PASS. [Checkpoint](docs/checkpoints/gate-3b.md).
- Gate 4A: confirmado por el usuario. Codespaces en `/workspaces/dardo`, keypair original y respaldo cifrado verificados. Helius HTTPS y WSS en Devnet y Mainnet PASS según el usuario. Deployer 3 SOL y reserva ≈17 SOL Devnet. Coste adicional $0 USD.
- Gate 4B: PASS local. Adaptador PumpSwap, relay y keeper verificados con `pnpm verify`. El RPC público permitió decodificar el pool oficial de ejemplo, que quedó bajo el mínimo de profundidad. Falta seleccionar un pool apto y correr la comprobación autenticada de los scripts en Codespaces. [Checkpoint](docs/checkpoints/gate-4b.md).
- Gate 4C: NOT RUN. Pausa antes de autorización de deployment, registro y smoke de Devnet.
- Devnet público: RPC de lectura PASS, faucet HTTP 410. Despliegue y smoke NOT RUN.
- Operación: Cloud para desarrollo. Codespaces para llaves, Helius, relay, keeper y deployment autorizado. GitHub para sincronización. Vercel para el futuro frontend público y Phantom para tesorería Devnet. OrbitFlare complementario.
- Deadline interno: 8 dic., 12:00 Monterrey. Cierre oficial en la especificación: 15:00 Monterrey.
