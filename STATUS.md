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
- Gate 4B: PASS local. El Product Owner confirmó `git pull --ff-only` a `8f20caf`, setup con pnpm 10.33.0 y Helius HTTPS/WSS en Mainnet y Devnet desde Codespaces. [Checkpoint](docs/checkpoints/gate-4b.md).
- Gate 4C: scripts preparados y verificados en local. TROLL/SOL cumple edad, procedencia y profundidad en snapshots públicos. La cobertura continua de 300 s, el preflight autenticado, el despliegue y el smoke real siguen pendientes. [Checkpoint](docs/checkpoints/gate-4c-prepared.md).
- Devnet público: el Program ID y su ProgramData estaban ausentes en la lectura confirmada del slot 528805463. Deployer con 3 SOL. Ninguna transacción enviada durante esta preparación.
- Operación: Cloud para desarrollo. Codespaces para llaves, Helius, relay, keeper y deployment autorizado. GitHub para sincronización. Vercel para el futuro frontend público y Phantom para tesorería Devnet. OrbitFlare complementario.
- Deadline interno: 8 dic., 12:00 Monterrey. Cierre oficial en la especificación: 15:00 Monterrey.

- Gate 4C Codespaces preflight: owner reported `rustup: command not found` before build; BLOCKED, no Devnet transaction. Host bootstrap fix `104a92c` installs missing Rustup from official Rust HTTPS installer without sudo/profile modification and keeps host Rust 1.89.0. Shell syntax checked locally; actual Codespaces install, SBF checksum, 300 s coverage, preflight, deployment and smoke NOT RUN after fix. Next: fast-forward main and rerun `bash scripts/gate4c.sh preflight` only. No changes to financial code, IDL, manifest or deployment approval.

- Gate 4C Codespaces retry: owner log shows Rust 1.89.0 installed, release SBF compile finished (5m07s), host IDL build finished (1m37s). Preflight stopped on `Custody files must be owned by you, private, and real files`. No deployment. Fix `bb963c7` restricts modes of owned real files/dirs using no-follow file descriptor, preserves ownership/type checks, identifies blocked basename. Isolated dummy-file test PASS (mode tightening, idempotency, symlink/wrong type/wrong owner refusal); integrated Codespaces preflight NOT RUN after fix. Exact original offender unknown. Next: pull main and rerun preflight only, retain log. No contract, IDL or manifest change.

- Gate 4C authenticated Codespaces preflight: PASS per owner terminal at main bf93252. Program original, SBF 730088 B and manifest hashes matched, deployment absent, roles verified; temporary program.json mode restricted. Deployer 3 SOL, needed 2.036632725 SOL, shortfall 0. TROLL canonical pool 4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama; 59 samples, 301s, volatility 2bps, spot/fast 0bps, fast/slow 1bps, min depth 58990772583 lamports, slot 476803197. No writes; deployment and smoke NOT RUN. Next: user-authorized deploy of unchanged baseline, then smoke.
- R07 design freeze APPROVED by owner; modular presentation separate from trading code required. Gate 4D higher-leverage release priority approved as goal; feasibility, ADR and implementation/test pending. See [R07 and higher leverage](docs/R07_AND_HIGH_LEVERAGE.md). Existing 10x source cap and tier criteria unchanged until safe reviewed replacement. No new quota reading.
