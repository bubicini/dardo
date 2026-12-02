# Gate 2 — avance del 2 de diciembre de 2026

La configuración se inicializa por la autoridad de upgrade verificada contra el
ProgramData de la red. Admin y autoridad de riesgo deben ser distintos entre sí y
de la autoridad de upgrade. Cualquier firmante puede pagar la propuesta de un
mercado. La identidad PDA es única por mint base, quote SOL y versión.

`pnpm build:program`, `pnpm test:validator` y `pnpm verify` pasaron. El Agave
local se inició con el SBF como programa upgradeable. El test rechazó otro
firmante y roles repetidos sin crear la configuración, inicializó con la
autoridad designada, rechazó una versión inválida y verificó propuesta y evento.
Una segunda propuesta de la misma identidad falló y preservó la primera.
IDL JSON y TypeScript regenerados desde Anchor. SHA-256 del SBF:
`71994b2f690b66f678c0d709be8bbba483ee1c69dc7c73b7362fdfc2eef0b4d8`.

Gate 2 sigue en curso. El bloque crítico de custodia incluye vaults de SOL,
margen, LP shares, nonces de posición, apertura y liquidación atómica. Se
solicitó High antes de iniciar ese bloque. Al terminar su verificación,
recomendar volver a Medium. Los servicios externos pueden habilitarse aparte.
