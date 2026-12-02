# Gate 1 — 2 de diciembre de 2026

**Resultado: PASS.** Especificación financiera, parámetros experimentales y
amenazas documentados. El motor puro Rust calcula PnL, cuotas/fees, reservas
por posición, shares, TWAP y límites de admisión. El SDK contiene la cotización
BigInt reproducible de settlement.

- `pnpm test:math` pasó con 12 pruebas Python, 7 pruebas Rust y 26 pruebas
  TypeScript. Los tres lenguajes concordaron en 26 casos de settlement.
  Rust también validó 8 casos de shares y 5 de TWAP.
- 1,000 intentos de transición del modelo de referencia y 1,000 cotizaciones
  Rust con semillas reproducibles comprobaron conservación en sus modelos.
- `pnpm verify` pasó completo con SBF, IDL consistente, LiteSVM, TypeScript,
  Next.js y Playwright. El programa SBF sigue siendo el probe de Gate 0.
- Evidencia de invariantes y pendientes en `docs/INVARIANTS.md`. No hay
  pruebas de custodia del protocolo hasta Gate 2.
- Presupuesto adicional utilizado: $0 USD. El tag `gate-1` identifica este
  checkpoint para la comprobación manual de cuota.
