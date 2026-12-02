# MASTER PROMPT V2 — CODEX EXECUTION EDITION

## Adaptive bounded-payoff perpetual markets | Hackathon release

**Nombre comercial:** pendiente. Usar `adaptive-perps` como slug técnico provisional, sin branding definitivo. **Estado:** especificación de desarrollo y MVP experimental, exclusivamente Devnet. **Entrega:** 8 de diciembre de 2026; congelar funcionalidades el 6, preparar entrega el 7 y cierre oficial 8 dic. a las 16:00 ET / 15:00 Monterrey (21:00 UTC); objetivo interno de envío 12:00 Monterrey; comprobar nuevamente antes de enviar. **Presupuesto adicional:** USD 0.

> **Mandato central:** aprovechar el trabajo open source existente para reducir el esfuerzo de implementación, no para sustituir nuestra innovación. Este documento integra y reemplaza como instrucciones operativas al MASTER PROMPT V2 y su addendum; no reemplaza su modelo económico. Léelo completo antes de editar el repositorio. El objetivo es un MVP AAA verificable, no un protocolo auditado ni un simulacro de producto.

## 0. Rol y objetivo

Actúa como Principal DeFi Protocol Architect, Staff Rust/Anchor Engineer, Security Engineer y Product Designer especializado en Solana. Construye un monorepo público reproducible con un programa Anchor, SDK TypeScript, terminal web, relay de precios, keeper, pruebas y documentación. Prioriza corrección económica y funcionalidad demostrable sobre cantidad de funcionalidades. No uses la marca provisional como nombre oficial. Escribe código de producción en inglés y documentación de cara al jurado en inglés; comunica avances en español.

**Tesis:** convertir activos long-tail de Solana en mercados de derivados sintéticos con capital segregado, payoff limitado, reservas de obligaciones, riesgo adaptativo y trading delegado. El 100x es un techo experimental, no una promesa de disponibilidad. El beneficio máximo se expresa sobre el margen inicial; el trader nunca recibe una obligación de deuda adicional. No se trata de un perp lineal convencional ni de exposición spot respaldada por tokens: documentar las diferencias y el riesgo de contraparte LP. No usar el término «anti-manipulación garantizada», «audited», «trustless» o «production-ready» sin evidencia.

### Principios de ejecución
- No inventar APIs, versiones, IDs de programas, mercados, firmas, resultados de tests, despliegues ni disponibilidad de servicios. Verificar SDKs, toolchain, reglas, endpoints y cuotas con fuentes oficiales antes de integrarlos. Fijar versiones compatibles y lockfiles. Registrar comandos ejecutados y su resultado real.
- No activar ni integrar una fase dependiente hasta superar sus gates. Se permite trabajo paralelo desacoplado en UI, docs y fixtures, sin simular que la integración está verificada. Ante una incompatibilidad, corregirla y documentarla; no ocultarla con mocks en el flujo live. Un replay explícito sí es admisible.
- Mantener una sola fuente de verdad financiera on-chain. El SDK y la UI muestran quotes estimados; el programa valida precios, límites, fees y balances. No depender de validaciones del frontend.
- Un cambio de alcance debe preservar invariantes, reproducibilidad y demo. Cada commit debe ser pequeño y verificable; no afirmar que se publicó en GitHub si no se realizó el push.

## 1. Infraestructura y alcance

- Solana Devnet únicamente, SOL nativo (lamports) como colateral y unidad de PnL; mercados MEME/SOL. USD solo como referencia visual, nunca como unidad de liquidación. No SPL ni ATAs para colateral; leer cuentas SPL de pools es válido para obtener datos.
- Mainnet se utiliza solo como fuente de datos públicos; nunca ejecutar trades, modificar cuentas o custodiar fondos reales. Devnet no verifica directamente las cuentas de Mainnet.
- Helius para lectura y WebSocket; OrbitFlare para RPC de Devnet si el plan y endpoint lo soportan. Comprobar cuotas, disponibilidad por cluster, expiración y faucet antes de empezar. Fallback RPC configurable, con backoff y deduplicación. No suponer airdrops o despliegues ilimitados.
- Next.js + TypeScript + Tailwind + Lightweight Charts (verificar licencia y atribución); wallet adapter compatible con la versión fijada. Vercel free tier para UI si disponible; relay y keeper como procesos locales, con modo replay autónomo. No alojar claves privadas en frontend ni exponer API keys mediante `NEXT_PUBLIC_`. RPC browser: endpoint público o proxy con métodos permitidos, cuotas y sin URL upstream en respuestas.
- P0: un mercado end-to-end obligatorio y segundo mercado de aislamiento en pruebas; reservas, longs/shorts, oráculo validado, riesgo adaptativo, settlement, sesión limitada, UI funcional y replay reproducible. P1: feed real de PumpSwap, segundo mercado visible, fábrica de propuestas y pulido avanzado. P2: funding bilateral, adaptadores adicionales, LPs con entradas/salidas intraperiodo, oracle quorum y extras. No sacrificar P0 por P1/P2; si una sesión no pasa seguridad, conservar firma de wallet y declarar P0 parcial, nunca lanzar una delegación insegura.

## 2. Contrato económico (normativo)

### 2.1 Unidades y cuentas

`M`: margen inicial entero en lamports, separado de fees pagados al abrir. `L`: leverage entero ≥1. `N=M*L`: nocional entero en lamports. `P0, P`: precio SOL por token normalizado a escala 10^18 (u128); usar decimales del mint al convertir reservas; validar precio positivo. `s`: long=+1, short=-1. `C`: múltiplo de ganancia máxima (4 por defecto, configurable solo para mercados nuevos o posiciones futuras). `R=M*C`: reserva LP máxima por posición. `BPS=10000`. No mezclar raw token amounts, lamports y precios. `u64` para balances y campos monetarios almacenados; `u128` para productos; magnitudes unsigned + signo explícito o `i128` con conversiones checked. Nunca usar float on-chain. Limitar parámetros para que `N * abs(P-P0)` y otras operaciones sean representables; usar mul-div checked o una implementación full-width auditada si los límites no bastan. Rechazar overflow/underflow; no saturar silenciosamente balances. Redondear créditos a favor del capital que los financia (floor), débitos/fees a ceil; evitar fees cero por dust. Los parámetros económicos quedan congelados por posición.

Cuentas: `GlobalConfig` (admin, risk bounds, pausas y autoridades); `Market` (mint, quote, parámetros, OI por lado, estado, pubkeys, contadores); `MarketVault` (capital LP); `MarginVault` por mercado (margen de traders libre y bloqueado); `UserMargin` por usuario y mercado (ledger); `LpPosition` (shares); `Position` (side, M, N, L, entry, reserve, fee budget, snapshot de parámetros, nonce, timestamps); `PriceFeed` (publicador, fuentes, ring, last-good, sequence); `SessionAuthority` (delegación); `FeeVault` (fees de protocolo y recompensas ya financiadas). Derivar PDAs con seeds documentadas y bumps canónicos; vincular todas las cuentas con `has_one`, seeds, owner, signer y constraints explícitos. Los vaults de SOL deben ser cuentas de propiedad/estructura coherente con el método de transferencia elegido: si program-owned, mover lamports por mutación autorizada y preservar rent; si system-owned PDA, usar CPI con `invoke_signed`. No mezclar ambos modelos. Preferir program-owned con data mínima y rent excluido del capital.

### 2.2 Solvencia por mercado

`V` = capital LP contabilizado, excluye rent, margen, fees y donaciones no reconciliadas. `R_total=sum(R_open)`. `free=V-R_total`. Invariante: `0 ≤ R_total ≤ V`, y el balance físico spendable del vault cubre V. Abrir requiere `R_total + R ≤ floor(V * utilization_bps/BPS)` (ej. 6000 bps iniciales, no certificado) y límites adicionales de OI total/direccional, tamaño individual y capacidad basada en profundidad. No confundir reserva con transferencia: se inmoviliza contablemente dentro de la bóveda. No netear obligaciones de longs y shorts para permitir más riesgo. OI contabiliza nocional bruto, separado de reservas; no se libera hasta settlement atómico. Cada posición dispone de R exclusivamente para su propio beneficio.

`MarginVault spendable ≥ Σ(user_free + user_locked)` por mercado. En apertura: debitar M de free, acreditar locked, reservar R en vault LP, incrementar OI y cobrar fee de apertura desde free adicional. Todo atómico. En cierre: computar payout, transferir PnL positivo desde LP vault al margin vault; si PnL negativo, transferir su magnitud desde margin vault al LP vault. M deja de estar bloqueado y su remanente neto se acredita a free. Fees y recompensa salen exclusivamente de fondos respaldados. Liberar R y OI exactamente una vez. Cerrar cuenta o conservar tombstone; nonce monotónico para impedir reutilizar identificadores. Retiro del usuario solo por authority y hasta free. No utilizar el balance físico como NAV sin reconciliar rent/donaciones. No permitir que donaciones alteren shares o capacidades directamente.

### 2.3 Shares LP: MVP conservador

Sin posiciones abiertas (OI=0 y R_total=0), depositar y retirar a precio de share basado en V, con min_shares/min_assets y redondeos floor. Primera emisión: shares=lamports aportados; posteriormente `shares=floor(deposit*total_shares/V)`. Redención `assets=floor(shares*V/total_shares)`; último LP recibe el residual contabilizado. Rechazar depósitos que emitan cero shares, depósitos si V=0 con shares existentes y retiros sin fondos. Mientras haya posiciones abiertas, bloquear nuevas suscripciones y redenciones LP (también si el retiro aparentemente cabe en free): evita transferencias de valor por NAV no realizado. Mostrar bloqueo claramente, con riesgo de liveness; no prometer retiro instantáneo. P2: NAV mark-to-market, epochs, colas y retiros sujetos a reservas y liquidez; requiere especificación y pruebas independientes. Si un mercado se vacía económicamente, solo reactivar mediante recapitalización explícita con tratamiento de shares previamente definido; fuera de MVP.

### 2.4 PnL, knockout y settlement

`raw_pnl = s * N * (P/P0 - 1)` calculado como magnitud entera `N*abs(P-P0)/P0` y signo, con ganancias floor/pérdidas ceil. `bounded_pnl=clamp(raw_pnl,-M,+R)`; payout bruto `M+bounded_pnl`. A 100x, umbral adverso base 85% de M (variación aproximada 0.85%), umbral favorable +400% M (4%). Para cualquier L, calcular condiciones por desigualdades racionales usando precios enteros, no por un precio redondeado UI. `max_profit=R`; liquidación cuando raw loss ≥ floor(M*8500/BPS), ajustada por mantenimiento devengado y reserva de costes. El umbral es trigger, no precio de ejecución garantizado. Gap adverso puede consumir todo M; gap favorable nunca excede R. Rechazar M tan pequeño que umbral o fee carezcan de granularidad. Una barrera short favorable que requiere caída >100% es inalcanzable; mostrarlo correctamente. No asumir que todos los trades pueden alcanzar ambos límites.

**Semántica explícita:** el programa decide con el último mark válido y fresco en la transacción de cierre. Si el mark actual cruza KO o cap, cualquier tercero puede invocar settlement y la misma función se usa para cierre voluntario. No afirmar first-touch continuo: si el precio cruza una barrera entre observaciones o revierte antes del keeper, podría no liquidarse. No hay automatización nativa en Solana; keeper intenta ejecutar, usuario/tercero también puede. Una política first-observed con historial no saltable por posición es P2 y requiere diseño separado. No congelar un precio manipulable de salida ni usar parámetros enviados por el cliente sin validación. `close_position` exige min_payout y expected sequence/limit razonable; keeper no puede escoger el receptor. Los pagos van únicamente al ledger del trader; reward a signer permitido.

**Fees y mantenimiento MVP (sin funding bilateral):** fee de apertura sobre N, cobrado de free adicional. Proponer 6 bps de apertura y 6 bps de cierre como parámetros de demo, no calibrados; cotizar impacto sobre margen. Fee de cierre se toma hasta el payout bruto disponible, nunca de reserva adicional. Mantenimiento en lamports devengado mediante un índice acumulativo no negativo (por lado si se usa skew); rate actualizado antes de cambiar OI, acotado por tiempo y parámetros. Solo se cobra del payout remanente, con límite total por posición (p.ej. 10% de M); no se crean créditos de funding. Para evitar que fees y mantenimiento muevan umbral de forma inconsistente, definir trigger usando pérdida raw + mantenimiento efectivamente exigible + fee de cierre estimada (cap por payout) ≥ presupuesto KO; mostrar el cálculo completo al usuario. Fee de cierre, mantenimiento y reward consumen el remanente en ese orden, con cap de cada cargo. Reward keeper: máximo 10% del margen residual tras fees/mantenimiento, solo para KO adverso, y máximo absoluto configurable; para payout cero, reward cero (liveness limitada; keeper altruista de demo). Event de cada cargo y receptor. Fee de protocolo se segrega; mantenimiento se acredita al LP vault como ingreso respaldado. No sumar la recompensa al payout ni pagar desde reserva extra. Para P0 se admite mantenimiento=0 y documentarlo; implementar el índice antes de anunciarlo. P2 funding bilateral: índices con signo, cálculo por intervalos y clearing de créditos pagados, nunca a partir del skew de cierre multiplicado por toda la vida del trade.

### 2.5 Risk engine adaptativo

El programa evalúa `max_leverage = min(global_cap, market_cap, oracle_cap, depth_cap, vol_cap, utilization_cap, skew_cap)` y los límites de notional y OI antes de abrir. Valores iniciales de prueba, NO recomendaciones de seguridad: tiers 5x,10x,25x,50x,100x. Usar inputs autenticados con timestamp, depth ejecutable estimada (no TVL nominal), edad/identidad del pool, desviación, volatilidad observada y capital reservado. El relay publica métricas; el programa aplica reglas deterministas. Métricas no verificadas de Mainnet son atestaciones, no proofs. Una caída de leverage permitido restringe aperturas nuevas; no cambia retroactivamente L ni umbral de una posición existente. Limitar exposición bruta y por lado según profundidad; ningún control de reserva reemplaza estos límites.

Política inicial explícita y versionada (fixture, calibrar antes de producción): depth SOL equivalente al coste para mover el precio 1% en el lado más débil; tiers de profundidad ≥10/50/250/1000/5000 SOL -> 5/10/25/50/100x; por debajo del mínimo, no abrir. Edad ≥1h/6h/24h/7d/30d respectivamente. Volatilidad = max desviación absoluta de observaciones válidas consecutivas en ventana 5 min; límites de 500/300/150/75/25 bps para tiers crecientes. Oracle cap 100 solo cuando spot y fast/slow son coherentes y la fuente satisface requisitos del tier; limitar a 10x para una única fuente validada en demo; 100x solo fixture claramente rotulado o fuente múltiple validada que cumple todos los límites. Utilización tras trade ≤30%/40%/50%/55%/60% respectivamente; seleccionar tier mayor que satisface todos los límites. Skew post-trade se controla con `abs(long-short)` absoluto respecto a depth y V; no prohibir el primer trade por ratio 100% de skew. Ejemplo inicial: N de posición ≤depth/4 y OI bruto ≤depth; exposición neta ≤depth/2, adicionalmente un cap de OI de V*factor configurable (p.ej. 2). Rechazar por defecto si faltan datos. Tests de monotonicidad y límites exactos. Parámetros del fixture no garantizan coste de manipulación suficiente ni seguridad económica real.

## 3. Oracle, breaker y liveness

- `OracleRelay`: detectar y validar pools elegibles PumpSwap; Raydium solo si queda tiempo, adaptador separado por tipo de AMM (CPMM/CLMM no comparten fórmula). Verificar owner/program ID oficial, mint pair, decimales, canonical pool, estado y balances/ticks adecuados. No calcular spot por simple ratio de vaults para un CLMM. Usar snapshots coherentes de cuentas; un log solo dispara lectura, no prueba precio. Suscribirse por cuenta, reconectar con snapshot y deduplicar. Fuentes múltiples solo si independientes, con desvío y profundidad verificados; de lo contrario etiquetar single-source.
- `PriceFeed` actualizado por signer autorizado explícito ligado al mercado. Payload: market, source config/version, spot, depth, vol, source slot, source observation time, sequence monotónico, timestamp de recepción on-chain, flags. No comparar slots Mainnet con Devnet. Validar firma, cuentas, secuencia estrictamente creciente, slot de origen no decreciente, timestamps razonables y precio>0. Clock on-chain como base para caducidad; timestamp de origen es afirmación del relay y no prueba finality. Evitar replay de snapshots antiguos como nuevos; exigir source slot avance para observaciones nuevas (o regla de desempate documentada). No sobrescribir un feed si el nuevo dato es inválido.
- Ring buffer de observaciones `(price, source_ts, seq)` con longitud suficiente para cadencia y ventana slow (p.ej. 64 observaciones a 5s para 300s + márgenes; ajustar tras medir compute/espacio). TWAP real: integrar precio por duración entre muestras y recortar a ventana; no media aritmética ni slots como segundos. Fast 30s, slow 300s; exigir historial suficiente, intervalos máximos y cobertura. Warmup: no abrir hasta cobertura; modo replay carga historial de forma visible. Limitar escritura del relay (p.ej. 5 s + actualización relevante, sin destruir cobertura); medir compute. Mark de P0: spot validado, con fast/slow como guard rails, no ejecutar contra un TWAP retrasado como si fuera spot. Validar freshness (p.ej. ≤15s recepción y origen, calibrar), divergencia spot/fast y fast/slow con umbrales versionados, coherencia de profundidad y secuencia.
- Estados `WARMUP`, `ACTIVE`, `REDUCE_ONLY`, `HALTED`. Riesgo elevado pero mark fresco y coherente: reduce-only, no aperturas, sí cierres/settlement. Stale, fuente inválida o divergencia severa: halt price-dependent instructions (incluye liquidaciones); mantener depósitos/retiros de margen libre y revocación. No permitir retiro LP si obligaciones abiertas. Reanudar tras N (p.ej. 3) observaciones coherentes, warmup si se perdió cobertura, y reglas deterministic. `last_good` para observabilidad, nunca usado como si fuera precio fresco. No usar emergency settlement discrecional sobre último precio en MVP. Si el feed falla indefinidamente, posiciones y LP pueden quedar bloqueados: limitación explícita; modo de recuperación transparente con autoridad de configuración, timelock/quorum P2, no sustitución arbitraria de fuente en demo. Pausa administrativa solo puede reducir riesgo y no mover fondos de usuarios. Documentar trust en upgrade authority y oracle authority; no denominar protocolo plenamente descentralizado.
- El keeper no tiene acceso a custodia ni autoridad de precios. Indexa positions mediante eventos + reconciliación de cuentas, revalida quote/sequence, simula si procede, envía, confirma, maneja blockhash/errores y reintentos idempotentes; settlement permissionless. Circuit breaker y stale visibles en terminal; logs sin secrets.

## 4. Market factory y session keys

Cualquier usuario puede proponer mint/market, pero activación requiere source config verificada y capital inicial, registro único por mint + quote + versión. El proponente no puede controlar el feed o cambiar parámetros unilateralmente. Canonical source registry, autoridades separadas. Estados proposed/active/paused; fees, tier y límites visibles antes de aportar. P0 un mercado preconfigurado funcional y un segundo mercado para comprobar aislamiento; P1 propuestas UI y activación autorizada. No afirmar listados completamente permissionless hasta descentralizar la verificación.

Session signer temporal por authority/market o allowlist, scope open/close únicamente, expiry en Clock, revocación, generation nonce y límites: max margin por trade, presupuesto acumulativo gastado (no se repone por cerrar), max notional, max leverage, número de órdenes y mercado. El owner siempre puede cerrar/retirar/revocar; session jamás depositar en nombre del dueño, retirar, cambiar destino, crear mercados, modificar oracle o permisos. Validar firma real y relación con UserMargin; no aceptar Pubkey sin signer. El keeper tiene ruta separada. Burner en memoria del navegador por defecto (no localStorage de secreto); recarga exige nueva sesión o almacenamiento cifrado explícito P2. CSP, no third-party scripts inseguros, botón revoke, indicador expiry y presupuesto. Fee payer: financiar burner con pequeña cantidad Devnet explícita o relayer limitado que valida programa/instrucciones/cuentas; no API pública para firmar arbitrariamente. No llamar gasless al flujo si usuario paga fees.

## 5. Interfaces, eventos e integración

Instrucciones: initialize_config, propose_market, activate_market, set_market_mode (restricciones), update_price, deposit_lp, withdraw_lp, deposit_margin, withdraw_margin, authorize_session, revoke_session, open_position, close_position, settle_position. P0 puede separar config/market init sin factory UI. Usar `expected_price`/limit de slippage, `expected_sequence` o tolerancia explícita, min_payout, expiry, client nonce; revalidar riesgo, fees y recursos en ejecución. No utilizar un ID de cliente como prueba de idempotencia sin restricción on-chain. Emitir events MarketCreated, MarketActivated, OracleUpdated, RiskModeChanged, LiquidityDeposited/Withdrawn, MarginDeposited/Withdrawn, SessionAuthorized/Revoked, PositionOpened/Settled con IDs, side, prices, raw/bounded PnL, fee breakdown, reserve/OI, reason, sequence. No almacenar secretos ni datos privados en events.

SDK compartido: tipos IDL generados, PDA derivation, quote conservador con BigInt, constructores de instrucciones, decoders, errores tipados, transacciones y confirmación. Verificar parity con vectores golden Rust/Python/TS; UI no transforma lamports con Number para contabilidad. UI usa datos confirmados y diferencia pending/confirmed/failed; no optimismo que simule fondos reales. Config de cluster y program IDs por entorno; no aceptar mainnet en demo. Explorer links a transacciones confirmadas.

## 6. Producto y experiencia AAA

Diseño original: terminal oscura, alto contraste, tipografía legible, responsive desktop/mobile, estados loading/empty/error/offline, teclado y accesibilidad, sin gráficos ni números falsos presentados como live. Nombre/logotipo provisional neutral. Vistas: Markets (liquidez, risk tier, fuentes, edad, leverage máximo, estados); Trade (velas Lightweight Charts, mark, KO/cap, long/short, margen, fees, leverage dinámico, max loss, max profit, slippage, session status, posición/settlement); Vaults (capital, R_total, free, shares, reglas de bloqueo, riesgo LP); Risk dashboard (freshness, divergencia, profundidad, OI/skew, explicación de rechazos y métricas de solvencia); Market proposal; Activity (firmas verificables). Mostrar expresamente MEME/SOL, margen máximo en riesgo, comisiones y PnL en SOL. No sugerir que 100x es seguro. Si se usa replay, etiqueta persistente REPLAY/TEST FIXTURE y no confundir con mercado real; feed live etiqueta MAINNET DATA → DEVNET RELAY, no mainnet trading.

Demo: flujo completo con market elegible, LP, sesión, posición, reserva visible, intento de sobreutilización rechazado, cambio de tier ante stress, withdrawal bloqueado, stale/halt, recuperación, settlement cap o KO, reconciliación de balances. Replay determinista con fixtures, transacciones reales localnet/Devnet si disponible, y script `demo` que produce firmas/estados. Separar test injection del feed live; no permitir override desde UI normal. Narrativa: bounded liability + adaptive risk + composable SDK, no «otro 100x».

## 7. Monorepo y seguridad operativa

```text
adaptive-perps/
  .github/workflows/ci.yml
  programs/adaptive-perps/{Cargo.toml,src/}
    src/{lib.rs,constants.rs,errors.rs,events.rs}
    src/state/{mod.rs,config.rs,market.rs,vault.rs,margin.rs,position.rs,session.rs,oracle.rs}
    src/instructions/{mod.rs,markets.rs,liquidity.rs,margin.rs,trading.rs,settlement.rs,oracle.rs,sessions.rs}
    src/math/{mod.rs,fixed_point.rs,pnl.rs,shares.rs,maintenance.rs}
    src/risk/{mod.rs,leverage.rs,solvency.rs,oracle_checks.rs}
  apps/web/
  packages/{sdk,idl}/
  services/{oracle-relay,keeper}/
  tests/{unit,integration,invariants,adversarial,fixtures}/
  scripts/{deploy,seed-markets,demo,verify-config}.ts
  docs/{PROTOCOL_SPEC,RISK_MODEL,THREAT_MODEL,ARCHITECTURE,DEMO,RUNBOOK}.md
  Anchor.toml Cargo.toml Cargo.lock rust-toolchain.toml
  package.json pnpm-workspace.yaml pnpm-lock.yaml
  .env.example .gitignore SECURITY.md README.md LICENSE
```

Use workspace scripts `lint`, `typecheck`, `test:math`, `test:local`, `build:program`, `build:web`, `demo:replay`, `deploy:devnet`. `anchor build` / tests run in pinned toolchain; CI runs local tests, Rust formatting/lint where compatible, TS lint/typecheck/build, secret scanning, no live credentials. Devnet smoke optional separate job. Include generated IDL and types from actual build, not hand-crafted placeholders passed off as verified. `Anchor.toml` default localnet for tests, separate `[programs.devnet]` and explicit deploy command; placeholder IDs until generated and synchronized. Never commit deployment keypair or wallet. `.gitignore`: `.env`, `.env.*` except `.env.example`, `.keys/`, `**/keypairs/`, `*-keypair.json`, `id.json`, `target/`, `node_modules/`, `.next/`, logs; do not blanket ignore JSON/IDL/locks. `.env.example` contains empty credentials and clear server/browser separation; secrets live in local files outside repo or hosting secret store. Redact RPC URL query strings in logs. Enforce rotation on exposure, least privilege (deploy/admin/oracle/keeper independent), devnet-only keypairs and no seed phrases. Document upgrade policy, program ID, build commit and roles. Runbook: RPC failover, stale oracle, keeper restart, funding shortage and replay mode.

## 8. Test strategy / definition of done

Write pure math tests before Anchor handlers. Golden cases: M=1 SOL, L=100, cap=4, +4% favorable yields +4 SOL gross profit; -0.85% triggers base KO ignoring costs; -10% bounded loss ≤M; reverse shorts; 1x short +400% unreachable; zero price/zero margin invalid; extreme decimal values; fee ceiling; integer boundaries; rounding conservation. Invariants after EVERY randomized state transition: physical balances cover ledgers; R=sum open reserves≤V; OI matches positions; payouts≤M+R; no negative balances; total SOL conserved across vaults/users/fees excluding rent and transaction network fees; no double settle; isolated market cannot consume another vault; LP issuance/redemption fair in flat state; session budget monotone and expiry/revocation enforced; risk tier monotonic under deteriorating inputs. Randomized/fuzz tests with reproducible seeds, and Rust unit tests plus Anchor local integration.

Adversarial tests: substitution of feed/vault/market/user/session, unauthorized writes, replay/oracle sequence regressions, future/stale timestamps, sparse ring coverage, manipulated depth/divergence, price gaps, concurrency contention on same market, zero-size dust, max u64/u128 and decimal overflow, rounding repeated microtrades, exhausted utilization, stale close/settlement refusal, recovery, duplicate nonce/double settlement, keeper payout destination, stolen session scope/fee payer, rent floor, donation, share dilution, withheld LP withdrawal, upgrade authority disclosures. Test no protocol funds move on rejected transactions (network fees and documented runtime effects excluded). Document residual risks: trusted relay can misprice within guards, thin-pool selection adverse, LP losses despite solvency, outages lock positions, keeper liveness, account contention, regulatory and audit requirements for any mainnet version.

Acceptance gates:
1. SPEC: financial state transitions and units reviewed; threat model; golden vectors and explicit P0/P1/P2.
2. MATH: pure Rust modules compile and pass golden/invariant tests; cross-language reference parity.
3. CONTRACT: account constraints, atomic transfers, local tests pass with real Anchor toolchain; no unverified IDL.
4. INTEGRATION: SDK, UI, keeper and relay/replay; full E2E local run; no secret exposure.
5. DEVNET: actual deployment, program ID, confirmed tx signatures, smoke test, published URL if hosting available. If no faucet/toolchain/hosting, label blocker and use local replay; do not claim Devnet deployed.
6. SUBMISSION: reproducible quickstart, video, README architecture + economic assumptions, test commands/output, risks, live/replay distinction, license, clean Git status and checked official submission requirements.

## 9. Reutilización selectiva integrada

### 9.1 Política de reutilización
- Percolator: referencia para aritmética entera, pruebas de propiedades y separación entre motor puro y wrapper. No importar el motor completo ni adoptar ADL, cross-margin, créditos de PnL no reservados o el slab multi-activo.
- percolator-prog: consultar INVARIANTS.md para autorización por generación, rollback, límites computacionales y recuperación. No desplegar su programa ni migrar a SPL/wSOL.
- percolator-match: consultar redondeo conservador de bid/ask. No copiar su spread fijo de 50 bps por lado ni integrar matcher CPI. Cualquier cambio de pricing requiere especificación económica y pruebas propias; no habilitarlo automáticamente.
- percolator-cli: consultar estructura de scripts, no usar cliente/ABI directamente (actualmente orientado a percolator-lean). Prohibido ejecutar scripts contra Mainnet. No copiar configuraciones de mercados o IDs.
- Percolator Launch y Perk: revisar componentes UI genéricos, patrones de testing y flujo de wallet, no importar instrucciones, SDK, bases de datos, backend, branding ni lógica de trading específica. Usar SDK propio derivado del IDL real.
- Cada incorporación directa requiere verificar licencia en el commit exacto, conservar avisos/copyright, registrar procedencia y modificaciones en THIRD_PARTY_NOTICES.md y documentar qué se creó durante el hackatón. Si no pasa revisión, reimplementar la idea o descartarla.

### 9.2 Gate 0: máximo 2 horas de exploración
1. Generar scaffold desde una plantilla oficial Next.js + Anchor o anchor init y comprobar versiones compatibles, sin mantener IDs de ejemplo. Realizar build y test de instrucción mínima antes del resto.
2. Elegir LiteSVM para integración rápida con el binario SBF, usando la dependencia de la plantilla compatible. Conservar smoke real en local validator o Devnet. No añadir dos versiones incompatibles de LiteSVM ni cambiar SDK de Solana a mitad de desarrollo.
3. Revisar candidatos de reutilización aislables (aritmética, tests, UI). Límite 30 minutos por candidato, dentro de las 2 horas. Adoptar solo si compila, licencia clara, tests propios pasan, no cambia semántica y ahorra trabajo neto. No instalar Percolator como dependencia por defecto.
4. Si el spike no concluye, seguir con V2 propia. No extender el deadline ni reducir tests de seguridad para adoptar upstream.

### 9.3 Verificación acelerada
- Mantener el modelo Python existente como oráculo de referencia, no como prueba del programa. Exportar vectores JSON con enteros representados como strings decimales; comparar Rust y TypeScript BigInt con el mismo corpus.
- Para mul_div, probar divisor cero, máximo admitido, overflow del producto, división exacta/no exacta, redondeo por dirección. Usar quotient + indicador de resto para ceil; evitar n+d-1 en ancho fijo. Usar límites explícitos o aritmética ancha revisada si necesaria. No importar helpers que saturen balances silenciosamente.
- LiteSVM: crear cuentas y ejecutar instrucciones reales, inspeccionar balances y bytes tras éxito y error. En fallos excluir network fee del fee payer y efectos de runtime documentados; no exigir rollback de la comisión de red. Verificar constraints, rent, concurrencia lógica, rechazo de cuentas sustituidas y CU en tamaños máximos admitidos. No confundir fixtures con estados alcanzables por instrucciones públicas.
- Añadir matriz de invariantes con ID, propiedad, ruta, test, estado y evidencia. Casos prioritarios: SOL conservado, reserva exacta, no doble settlement, fee limitado, nonce/incarnation persistente, expiración y revocación A→B→A, retry con blockhash nuevo sin duplicar intención, límites firmados de precio/fee y rollback tardío. El nonce/generation debe residir en estado persistente o la identidad no debe poder reutilizarse.
- Medir CU y duración de tests, no prometer speedups cuantitativos sin medir. Kani opcional tras P0, para funciones puras pequeñas; no ejecutar todas las pruebas upstream ni afirmar verificación formal por usar sus patrones.

### 9.4 Operaciones y UX
- Keeper: suscripción de eventos más reconciliación periódica de posiciones, cola acotada, idempotencia por posición/generación, backoff y confirmación de transacciones. Cualquier cranker puede invocar settlement válido; no confiar en su PnL calculado off-chain. Reintentos releen estado y feed. No agregar matcher, indexador SQL o backend de autenticación de terceros al camino crítico.
- Frontend: priorizar wallet connect, tabla de posiciones, chart, estados de transacción y componentes UI independientes. Reutilizar solo UI desacoplada del protocolo y con licencia compatible. No confundir cotizaciones de un SDK externo con el settlement propio.
- Si se mide spread, mostrar coste sobre margen y no solo bps de nocional. Cualquier ajuste de fee o pricing se prueba a 1x, 10x, 50x, 100x, para ambos lados; conservar las restricciones del prompt V2.
- Mantener 100x como límite experimental sujeto al risk engine, no como promesa universal. No introducir nuevos parámetros sin evidencia y no habilitar fondos reales.

### 9.5 Fuentes revisadas
- https://github.com/aeyakovenko/percolator (README v16.9.1 y estado de pruebas al 25 nov. 2026)
- https://github.com/aeyakovenko/percolator-prog y https://github.com/aeyakovenko/percolator-prog/blob/main/INVARIANTS.md
- https://github.com/aeyakovenko/percolator-match
- https://github.com/aeyakovenko/percolator-cli
- https://github.com/dcccrypto/percolator-launch
- https://github.com/kai-builds-ai/perk-protocol-public y https://github.com/kai-builds-ai/perk-protocol-public/blob/main/PROOF-SPEC.md
- https://www.anchor-lang.com/docs/testing/litesvm
- https://solana.com/developers/templates/nextjs-anchor
- https://solana.com/developers/docs/programs/build-first-program
- https://hackathons.solana.com/hackathons/perps-and-prediction-markets (open-source permitido si se declara)


## 10. Contrato de trabajo con Codex (normativo)

### 10.1 Entorno, autonomía y continuidad

Trabaja sobre archivos reales en el repositorio abierto, no generes una respuesta compuesta únicamente por snippets. Si hay archivos, inspecciona `git status`, árbol, instrucciones `AGENTS.md`, lockfiles y cambios existentes; no sobrescribas trabajo del usuario, no resetees ramas, no borres historial. Si el directorio es nuevo, inicializa la estructura sin commits vacíos ni IDs ficticios. Usa el slug `adaptive-perps`; centraliza branding, metadata, nombres públicos, logo y colores en un módulo para renombrar el producto sin migrar PDAs ni cambiar el program ID. El nombre de programa y seeds son identidades técnicas estables, no nombres comerciales.

Al inicio, lee este documento, `AGENTS.md`, `PLAN_EJECUCION.md` y `STATUS.md` si existen. Si no existen, crea versiones breves y mantenibles. `STATUS.md` contiene: fecha/hora local, gate actual, commit, tareas PASS/FAIL/BLOCKED/NOT RUN, comandos reales, rutas de evidencias, riesgos, acciones manuales y siguiente tarea concreta. `docs/DECISIONS.md` registra ADRs con motivo, alternativa descartada y efecto; `docs/INVARIANTS.md` enlaza requisito a test; `docs/TOOLCHAIN.md` fija versiones y comandos reproducibles. `docs/SUBMISSION.md` mantiene links y checklist de entrega. Actualízalos al final de cada milestone y antes de terminar una sesión; no dependas de memoria del chat.

Ciclo de ejecución: inspeccionar → elegir una unidad pequeña que avance el gate → escribir test/criterio → implementar → ejecutar comprobaciones → revisar diff → corregir → registrar resultado → continuar si hay tiempo y dependencias. No pedir aprobación para decisiones locales reversibles ya cubiertas por este prompt. Si una elección altera economía, custodias, scope, licencias o publicación externa, documenta el tradeoff y solicita intervención cuando sea necesaria. No simular aprobación. No instalar software fuera de permisos, elevar privilegios, desactivar sandbox, exponer secretos, gastar dinero, conectar una wallet real ni desplegar en Mainnet. Las acciones externas (push público, Vercel, deploy Devnet, submission, creación de cuentas) requieren credenciales y autorización de usuario cuando corresponda; preparar comandos y continuar con tareas independientes si faltan.

Si hay agentes paralelos, asignar propiedad de archivos: contrato+math, SDK/tests, UI, y docs/ops. Usar interfaces y vectores acordados; no duplicar estado financiero ni permitir cambios concurrentes sobre IDL, lockfile, seeds o constantes. Integrar en rama principal tras tests; revisar diffs y conflictos explícitamente. Si solo hay un agente, seguir ruta crítica secuencial y usar UI scaffold en paralelo conceptual, no prometer ejecución simultánea. No crear tareas innecesarias para aparentar progreso.

### 10.2 Política Git y definición de evidencia

Commits atómicos con prefijos `chore`, `feat`, `test`, `fix`, `docs`, `ci`. Ramas sugeridas por día, no obligatorias si retrasan el trabajo. No hacer commit de claves, archivos .env, dumps, binarios enormes o caches; verificar `git diff --check`, staged diff, secret scan y archivos generados. Versionar Cargo.lock, pnpm-lock.yaml, fixtures y vectores de prueba; IDL generado desde build real y regenerado en CI. Si no hay permiso para commit/push, dejar diff y comandos. Nunca inventar SHA, firma de transacción, URL o usuario de prueba. No cambiar tests para ocultar bugs, eliminar validaciones, usar `skip` sin motivo visible ni sustituir ejecución real por logs fabricados.

Estados: PASS = comando ejecutado y resultado esperado observado; FAIL = ejecutado y falló; BLOCKED = precondición ausente; NOT RUN = no ejecutado. Distinguir unit math, integration LiteSVM, local validator y Devnet. Un fixture válido no es un feed real. Un build del host no es `anchor build`. Un deployment local no es Devnet. Un sitio que muestra mock data no es el flujo on-chain. Etiquetar todo explícitamente.

### 10.3 Gate 0, entorno mínimo y comandos

En la primera sesión: comprobar `git --version`, `rustc --version`, `cargo --version`, `solana --version`, `anchor --version`, `node --version`, `pnpm --version`, disponibilidad de Python y espacio; registrar outputs reales, no inventar versiones. Elegir versiones por compatibilidad oficial del scaffold y resolver binario SBF/LiteSVM; no actualizar dependencias por moda. En macOS verificar arquitectura arm64/x86_64 y herramientas de instalación antes de elegir paquetes. Si el entorno Codex cloud carece de toolchain, preparar script bootstrap verificable o CI reproducible y proporcionar comandos para la máquina local, sin confundir eso con compilación. La prueba mínima debe crear cuenta, escribir estado y comprobar error con LiteSVM y un programa Anchor compilado. El presupuesto de exploración upstream es 2 horas de trabajo activo total; si bloquea, usar `anchor init` y un scaffold Next.js mínimo, no cambiar de stack.

Definir scripts raíz (nombres son contrato de UX; implementación real y adaptada al gestor elegido): `pnpm setup:check`, `pnpm build:program`, `pnpm test:math`, `pnpm test:local`, `pnpm test:invariants`, `pnpm test:adversarial`, `pnpm generate:idl`, `pnpm typecheck`, `pnpm lint`, `pnpm build:web`, `pnpm dev`, `pnpm relay:live`, `pnpm relay:replay`, `pnpm keeper`, `pnpm seed:local`, `pnpm smoke:devnet`, `pnpm demo:replay`, `pnpm verify`, `pnpm deploy:devnet`. Cada script debe tener instrucciones, precondiciones y salida no cero ante fallo; no declarar scripts no implementados como funcionales. `pnpm verify` no requiere secretos ni RPC de pago. Localnet/LiteSVM por defecto para tests; Devnet explícita en deploy y smoke. Validar cluster en scripts y en runtime antes de escribir; si no es local o Devnet, abortar. Solo lecturas públicas en Mainnet. No publicar keys ni credenciales en logs, fixtures o CI. Mantener `.env.example` por ambiente con campos vacíos y validación tipada al arranque.

Variables propuestas (ajustar según dependencias verificadas): `SOLANA_CLUSTER`, `DEVNET_RPC_URL`, `DEVNET_WS_URL`, `MAINNET_READ_RPC_URL`, `MAINNET_READ_WS_URL`, `HELIUS_API_KEY`, `ORBITFLARE_RPC_URL`, `PROGRAM_ID`, `DEPLOY_KEYPAIR_PATH`, `ADMIN_KEYPAIR_PATH`, `ORACLE_KEYPAIR_PATH`, `KEEPER_KEYPAIR_PATH`, `RELAY_MODE`, `REPLAY_FIXTURE_PATH`, `NEXT_PUBLIC_SOLANA_CLUSTER`, `NEXT_PUBLIC_PROGRAM_ID`, `NEXT_PUBLIC_PUBLIC_RPC_URL`. Las `NEXT_PUBLIC_*` solo contienen valores públicos; una URL con token no lo es. Separar env de servidor y browser. No exigir todas las keys para replay. No aceptar URL upstream arbitraria desde un cliente en un proxy. Evitar endpoints de firma en el servidor web.

## 11. Especificaciones de implementación adicionales (sin modificar el modelo V2)

### 11.1 Aclaraciones normativas de contabilidad

El límite de utilización del 60% y los límites de tier son reglas de admisión de posiciones nuevas, no promesas de que la utilización se mantendrá después de pérdidas LP. Si V disminuye tras un settlement, la utilización de reservas restantes puede aumentar; no liquidar otras posiciones ni relajar sus garantías por ello. Demostrar algebraicamente que al pagar `pnl≤R_i`, `V'=V-pnl+maintenance`, `R_total'=R_total-R_i`, de modo que `V'-R_total'≥V-R_total` antes de otros flujos. En P0 no hay otras salidas LP mientras existan posiciones. Rechazar apertura si el nuevo estado excede cualquier límite; reducir riesgo ante deterioro sin reescribir posiciones abiertas.

Por cada transición, documentar cuentas de origen y destino y deltas físicos y lógicos. En apertura: M se mueve entre ledger free y locked sin transferencia física; fee de apertura se mueve del MarginVault al FeeVault y se resta de free; R solo cambia contabilidad LP. En settlement: mover PnL entre LP y MarginVault; descontar fee/maintenance/reward del gross respaldado y transferirlos a FeeVault, MarketVault y keeper según corresponda; acreditar payout a free y reducir locked por M. Si se acumula un reward en lugar de pagarlo directamente, registrarlo como obligación específica financiada y añadir claim seguro; para P0 pagar directamente al signer permitido. Suma de cambios físicos y de ledgers debe concordar. Cuentas de rent se pagan/reembolsan por separado al destinatario autorizado; ninguna recompensa depende del rent de una posición. La contabilidad excluye donaciones no reconciliadas, que no aumentan NAV, margen o capacidad; definir destino fuera del MVP sin permitir apropiación arbitraria. Fees de apertura y cierre son adicionales al riesgo de M; la UI debe mostrar desembolso M+fee de apertura+fees de red, no prometer pérdida total limitada exactamente a M incluyendo todos los costes.

KO: fijar y documentar una única convención de comparación integer para Rust/TS/Python. El modelo existente redondea pérdidas hacia arriba y usa `loss_bounded + close_fee_effective + maintenance_effective >= floor(M*8500/10000)`; usar esa convención de lamports como trigger normativo del MVP y derivar las barreras indicativas de la misma cotización, no de float. El trigger base 0.85% a 100x solo corresponde a fees y mantenimiento cero; con close fee 6 bps y mantenimiento cero, el umbral ideal aproximado es 0.79%. Confirmar exactitud mediante golden tests a un lamport del umbral. Definir CAP por beneficio acotado igual a R; si un fee extremo permitiera razones simultáneas, prioridad KO como modelo original y rechazar configuraciones que hagan una posición liquidable al abrir. `settle_position` permissionless solo para KO/CAP calculados con mark vigente; `close_position` por owner o sesión válida. Recompensa solo en ruta permissionless KO, nunca en cierre voluntario. No confiar en un reason enviado por cliente. No permitir claims de first-touch.

Separar cálculo de quote puro y comprobación del estado. Bounds explícitos por campo y por producto intermedio, y un proof sketch/documento de por qué son suficientes. No hacer cast `as` que trunque un valor financiero no validado. Usar `BigInt` en TS y strings decimales en JSON, no `number` para lamports, u128 o IDs. Tests para rounding de ganancias/pérdidas, cuota de shares, max payout, fees sobre gross cero y U64/U128. El modelo Python incluido es parcial y no normativo ante contradicciones con este documento; actualizarlo mediante tests independientes antes de exportar los vectors. No usar su `Market.open` como prueba del motor de riesgo completo.

### 11.2 Interfaces y mapa de permisos

Definir schemas con Anchor y generar IDL, no codificar discriminators manualmente salvo motivo verificado. Seeds sugeridas con constantes ASCII y keys/nonce en little endian estable: config, market(mint, quote, version), lp_vault(market), margin_vault(market), fee_vault(market), feed(market), lp_position(market, owner), user_margin(market, owner), session(user_margin), position(user_margin, position_nonce). Congelar y documentar layout, tamaños máximos, bumps, lifecycle, payer, close recipient. Quote SOL usa identificador canónico de mercado de referencia; evitar que un mint libre elija autoridad de oráculo. No usar `init_if_needed` sobre cuentas de identidad reutilizable salvo prueba explícita de no reinicialización. Mantener UserMargin/contador persistente en MVP, o diseñar identidad de encarnación que no se reinicie. Migraciones y resize fuera de P0.

| Instrucción | Firmante / permiso | Aceptación indispensable |
|---|---|---|
| initialize_config | autoridad de despliegue definida | una sola config, roles distintos, límites bounded |
| propose_market | cualquier signer | registro único, sin poder de activación ni de feed |
| activate_market | admin/risk autorizado | fuente y configuración aprobadas, vaults vinculados; no trading hasta capital e historial suficientes |
| set_market_mode | autoridad restringida | solo limitar riesgo; no mover capital ni saltar guard rails |
| update_price | oracle signer del market | source/version/seq/time válidos, status coherente |
| deposit_lp / withdraw_lp | owner LP | share limits, sin OI/reservas abiertas, solvencia física |
| deposit_margin / withdraw_margin | owner | depósito/retirada libre segregados; destino owner, nunca sesión |
| authorize_session / revoke_session | owner | generación monotónica, expiración, budgets, scope |
| open_position | owner o sesión | nonce, price/fee/expiry bounds, feed, risk, M y R financiados |
| close_position | owner o sesión | fresh mark, bounds/min payout, un solo settlement |
| settle_position | cualquiera | KO/CAP verificados on-chain; destino propietario y reward acotado |

Admin pause tiene precedencia sobre apertura; la reanudación autorizada solo elimina esa pausa y nunca fuerza ACTIVE si feed/risk no cumplen. Autoridad de upgrade documentada y separada de oracle; no renunciar a ella irreversiblemente sin decisión del usuario. En P0 no agregar instrucciones de extracción global ni retiro discrecional de LP. Si se agrega claim de fees de protocolo, debe consumir únicamente ledger FeeVault y destinatario fijado, con tests; diferirlo si no es imprescindible. Depositar LP antes del primer trade; propuesta/activación no puede hacer depender el funding de una cuenta todavía inexistente: separar inicialización y elegibilidad de trading.

### 11.3 Concurrencia, cotizaciones y sesiones

Cada quote de SDK lleva market, side, M, L, N, fee breakdown, mark, sequence, expiry, max entry price/min entry price según lado, max fee, min payout si cierre y parámetros congelados. On-chain verifica límites firmados, no solo un precio esperado. Una retry con nuevo blockhash conserva client intent/position nonce; reconciliar estado antes de crear otra intención. Dos aperturas concurrentes sobre el mismo Market deben revalidar contra estado actualizado; no repartir reservas en múltiples cuentas sin bloqueo coherente. Para cierre permissionless, usar estado actual validado sin permitir al keeper seleccionar payout/recipient arbitrario. Eventos contienen identificadores para reconciliar, no sustituyen estado confirmado. Simular no es garantía de éxito.

Para sesiones usar generación esperada en cada trade delegado y expiración `Clock`, no solo verificar la pubkey; probar A→B→A, revocación entre firma y confirmación, budget exhaust, scopes cross-market, nonce duplicado y exceso de leverage. `max_margin` por trade, presupuesto acumulado y límite de fee de sesión deben cubrir exposición real, incluida apertura y costes acordados; un cierre no restaura el presupuesto. Owner puede cerrar cualquier posición propia aunque la sesión expire o cambie. Burner en memoria, nunca registrar secret key en analytics o crash reports, nunca solicitar seed phrase. Mostrar saldo de gas Devnet, permisos y revoke; el relayer es opcional y no firma transacciones arbitrarias. Si no se puede validar sesión de forma segura, wallet-signing es fallback funcional y se registra feature pendiente, no fingir 1-click.

### 11.4 Riesgo, oracle y replay

El risk engine usa una tabla versionada por tier con depth en lamports, edad en segundos, volatilidad bps y utilización proyectada; aplicar al trade hipotético completo. No convertir TVL a depth sin fórmula del adaptador. Elegir umbrales de divergencia, máximo gap, source age, cadence, límites globales, min margin y max notional explícitos en `docs/RISK_MODEL.md` y fixtures antes de implementar handlers. Valores no fijados en V2 son parámetros experimentales, no garantías económicas; proponer una elección mínima justificada y tests boundary. No reducir umbrales para hacer pasar una demo live. Por ejemplo: 5 segundos de cadence, 30/300 s TWAP, 15 s max age provisional, ring dimensionado para cubrir slow con margen; exigir cobertura efectiva y tiempo de origen creciente. Evaluar freshness en cada instrucción dependiente de precio incluso si el relay no escribe nuevo estado. No confundir persistencia de status con evaluación dinámica por Clock. Validar datos entrantes y evaluar health por separado: una observación estructuralmente válida pero divergente puede registrar breaker, no activar trading ni convertirse automáticamente en mark utilizable. Un error de instrucción no puede a la vez persistir cambio de estado; usar status efectivo derivado o update exitoso que registre breaker. Reglas de recuperación explícitas, deterministic y sin backdating. Guardar timestamp de recepción y de fuente, dedup source slots, invalidar historial insuficiente; acotar compute y memoria.

Replay: fixture de precios/métricas versionado y con seed, mercado de demo separado del live, authority separada si es posible, etiqueta inmutable `REPLAY/TEST FIXTURE` en config y UI, no permitir inyectar precios en mercados live. En LiteSVM usar control de Clock de la herramienta, en Devnet no falsear Clock: warmup real o fixture determinista con historial legítimamente cargado por una ruta exclusiva de replay auditada; si eso no es viable, correr replay en local y grabarlo. No usar una bypass de autenticación o stale checks para mostrar la demo. Registrar mercado, source, mode y firma de updates. No mezclar candles históricas reales con precios fixture sin etiqueta. Historial de 5 min se puede preparar antes de demo; el objetivo es reproducibilidad, no fingir que el mercado tiene liquidez real.

Keeper: leer posiciones abiertas y feed, evaluar reason con SDK, enviar únicamente transacciones válidas, reconciliar al iniciar, reconectar, deduplicar por PDA/generation, confirmar y volver a leer. Procesos sin dinero real. Backoff limitado y rate limit, health status, last successful update, queue length, confirmed/fail count; no loops de transacciones a un feed stale, no pedir todos los RPCs sin límite. Si reward=0 en gap extremo, keeper de demo aún intenta settlement, pero no afirmar incentivo suficiente en producción.

## 12. Producto AAA: especificación de experiencia y criterios de aceptación

Producto pensado para traders y LPs, no solo desarrolladores. Una pantalla Trade prioriza jerarquía funcional: header con cluster y modo, selector de mercados, mark y freshness, gráfico de velas con barreras KO/CAP indicativas, panel de orden y risk engine, posiciones y actividad debajo. Sidebar o navegación Markets, Trade, Vaults y Risk; Market Proposal se habilita solo si funciona. Desktop 1440/1280 y móvil 390: evitar scroll horizontal en layout salvo tabla intencional, truncar IDs con copy, probar contraste y teclado. Usar una paleta neutral oscura con color de acento provisional; verde/rojo no únicos indicadores (labels), números tabulares, spacing consistente, sin gradientes decorativos excesivos, sin logotipo o branding de otros productos. No perder tiempo creando un sistema de diseño complejo. Componentes de gráficos con licencia/atribución verificada; si data insuficiente, mostrar vacío honesto. No copiar terminal completa de Launch o Perk.

Flujos obligatorios: conectar wallet Devnet/local, comprobar cluster, obtener SOL de prueba por método autorizado, seleccionar mercado y ver origen de precio, depositar LP/margen, habilitar o rechazar sesión con fallback wallet, introducir M/L/side, leer quote y fee, confirmar trade, mostrar pending/confirmed/error y tx link, ver reserva real en dashboard, cerrar/settle, reflejar payout, retirar margen libre, retirar LP cuando flat. Mostrar error tipado y acción de recuperación. Bloquear botón de abrir si feed inválido/market no elegible, pero aclarar que la comprobación on-chain es definitiva. Un trader no necesita entender PDAs para operar; un juez sí puede expandir “How it works” y comprobar accounts y balances. Estados necesarios: wallet disconnected, wrong cluster, no test SOL, loading, stale, warmup, reduce-only, halted, no LP, insufficient margin, limit rejected, pending, failed, confirmed, empty history, no chart data, offline. No exponer balances falsos ni autogenerar volumen/usuarios. Todos los montos contables denominados en SOL con precisión adecuada y tooltips de fees. USD solo informativo si fuente válida.

Dashboard: V, reserved, free, utilization vs admission cap, OI long/short, absolute skew, current max leverage, tier threshold actual, source type, seq/time, depth estimate, observed volatility, breaker reason, LP lock status. No usar score 0–100 no definido. El botón de apertura explica qué criterio falla. Ante reducción de riesgo, mostrar “existing positions unchanged”. Ante halt, mostrar que settlement depende de recuperación y LP puede quedar bloqueado. Test de UI compara quote con vector golden y resultado confirmado, no solo screenshot. No usar `mock` en flujo final salvo replay explícito y separado. Revisar build real Next.js, consola sin errores inesperados, no keys en client bundle y mobile con Playwright si disponible.

## 13. Plan de verificación y matriz de aceptación

Crear `docs/INVARIANTS.md` y test suite que cubra, como mínimo, esta matriz; nombres sugeridos, adaptar a framework real y registrar command/test path.

| ID | Propiedad | Evidencia mínima |
|---|---|---|
| INV-001 | Conservación de lamports y ledgers | randomized transitions + balance real LiteSVM; excluir rent/network fee según corresponda |
| INV-002 | Reservas exactas y V>=R_total | open, win, loss, concurrent admission, post-loss utilization |
| INV-003 | PnL bounded para ambos lados | gap adverso/favorable, fee caps, 1x unreachable cap, 100x boundary |
| INV-004 | Atomicidad | error tardío, comparar accounts antes/después sin fee de red |
| INV-005 | LP fair shares flat | multiple LPs, rounding, final residual, donations, open positions lock |
| INV-006 | Identity e idempotencia | double settle, same nonce, close/reinit, retry blockhash |
| INV-007 | Aislamiento de mercados | cross-market feed, vault, position y signer mismatch |
| INV-008 | Authorizations | admin, oracle, owner, keeper y session; no retiro delegado |
| INV-009 | Session scope | A→B→A, expiration, revocation, cumulative spend, fee payer |
| INV-010 | Oracle freshness e integridad | stale/future, duplicate seq, replay, wrong source, coverage gaps |
| INV-011 | Risk policy | boundary de todos los tiers y caps, monotonicidad, post-open checks |
| INV-012 | Liveness policy | warmup, halt, reduce-only, recovery y free margin withdrawal |
| INV-013 | Quote bounds | min payout, signed slippage/fee/expiry, expected generation |
| INV-014 | Fixed-point parity | same golden corpus Python, Rust y TS; extremos y rounding |
| INV-015 | Compute y storage | measure CU/account size en máximos permitidos, no unbounded loop |
| INV-016 | Secret hygiene y cluster | scan repo/client, no Mainnet write, invalid config rejected |

Unit tests: `cargo test` para módulos puros, `python -m unittest -v` para referencia, test TS BigInt. Property tests con seeds reproducibles, registrar count y fallos; al menos corpus determinista y 1,000 transiciones de referencia como baseline, no sustituir integración. Exportar `tests/fixtures/golden_vectors.json` con schema version, decimal strings, expected error codes, parámetros y resultados; incluir casos derivados independientemente para evitar validar un bug común por copiar código. LiteSVM debe cargar `.so` real, crear cuentas vía instrucciones públicas para happy path, fixtures directos solo para edge cases identificados; probar rent, owner, signer, substitutions, bump y rollback. CI corre build SBF y tests cuando toolchain esté disponible. Usar local validator/Devnet smoke para confirmar compatibilidad fuera de LiteSVM. Kani opcional y limitado a funciones puras, nunca declarar formal verification completa.

Benchmarks: medir compute units de open/close/update a ring lleno y latencia de confirmación en muestra pequeña Devnet; reportar tamaño de muestra, cluster, fecha y entorno. No prometer TPS/latencia comercial; separar tiempos RPC y confirmación. Review previo a release: revisar cada handler y account constraint, fees/redondeo, arithmetic bounds, rent, replay, autoridad, paths de error, dependencias, secrets; no llamar auditoría profesional a esa revisión. Un P0 failure de solvencia, permisos, settlement o aislamiento bloquea release operativo.
## 14. Plan de acción y calendario de ejecución

Los gates de esta sección son la secuencia de ejecución canónica; refinan las categorías de aceptación de la sección 8. No reiniciar trabajo ya aprobado cuando se reanude una sesión. Priorizar terminar una vertical completa sobre implementar todos los módulos a medias. Las fechas y checkpoints son objetivos de planificación, no garantías de duración. Zona horaria America/Monterrey (UTC−6 para el plazo confirmado). Asumir equipo pequeño, posiblemente una persona, hasta que el usuario indique lo contrario.

### Gate 0 — Bootstrap y reutilización (2 dic., primera sesión)

- [ ] Inspeccionar repositorio y entorno, registrar toolchain real, tiempo restante y acceso a Devnet.
- [ ] Crear configs de seguridad, workspace, AGENTS.md, STATUS.md, plan y documentación de decisiones.
- [ ] Revisar plantilla Next.js + Anchor oficial y candidatos upstream con límite total de 2h. Registrar commit/licencia de cualquier código utilizado. Si no es compatible, descartarlo y usar implementación propia.
- [ ] Compilar programa mínimo SBF, ejecutar test LiteSVM y build UI básico. Resolver IDs y rutas sin publicar secretos. Confirmar capacidad de obtener SOL de prueba con faucets autorizados.
- [ ] Crear estructura de CI, fijar lockfiles y verificar instalación reproducible.
- **Salida:** build y test mínimo con evidencia, o blocker explícito con fallback y trabajo independiente. No confundir scaffold con protocolo.
- **Commit sugerido:** `chore: bootstrap pinned Solana workspace`.

### Gate 1 — Especificación congelada y motor matemático (2 dic.)

- [ ] Extraer de este prompt `PROTOCOL_SPEC.md`, `RISK_MODEL.md`, `THREAT_MODEL.md`, matriz de cuentas/autoridades y `INVARIANTS.md`. Resolver unidades, bounds y parámetros experimentales pendientes; registrar ADRs.
- [ ] Importar modelo de referencia Python existente si se entregó; comprobarlo y ampliarlo antes de generar vectores. No usar floats.
- [ ] Implementar math Rust: mul_div, fixed point, PnL, settlement breakdown, reserve, shares, risk tier y TWAP. P0 maintenance=0; preservar interfaz para fase posterior, no incluir funding bilateral.
- [ ] Crear golden corpus con long/short, 1/10/25/50/100x, boundary KO/CAP, gaps, fees, overflow, shares y TWAP; pruebas independientes. Ejecutar Python/Rust, preparar paridad TS.
- [ ] Diseñar UI shell y contratos de interfaces SDK en paralelo sin falsear integración.
- **Salida:** math tests PASS, unidades y semántica freeze, golden vectors versionados; errores críticos bloquean handlers financieros. `feat: implement bounded payoff math and solvency invariants`.

### Gate 2 — Core on-chain y vertical del protocolo (3 dic.)

- [ ] Implementar config, market, vaults, LP shares, margin deposit/withdraw, account constraints, nonce persistente.
- [ ] Implementar open, close y settle con transferencias atómicas, límites firmados, fees, eventos y reservas. Usar un feed de fixture autenticado bajo las restricciones del test; nunca añadir bypass de oracle como código live.
- [ ] Probar happy path con instrucciones reales: LP deposit → margin deposit → open → reserve → close/settle → withdraw cuando flat. Añadir long y short, KO y CAP, mercado aislado, rent y rollback.
- [ ] Generar IDL auténtico y SDK mínimo; UI muestra balances confirmados en entorno local.
- [ ] Verificar todos los invariantes económicos de core; ejecutar `anchor build` y LiteSVM; revisar diffs y tamaño de cuentas.
- **Salida:** primera vertical local completa, no solo cálculos. `feat: wire native SOL vaults and atomic settlement`.
- **Punto de control:** si al final del día no existe vertical ejecutable, eliminar extras, no agregar adaptadores ni branding.

### Gate 3 — Oracle, adaptive risk, session y seguridad (4 dic.)

- [ ] Implementar ring, TWAP por duración, freshness, health states, recovery y tier selection con el esquema acordado. No aceptar input de riesgo del usuario como verdad.
- [ ] Completar authorization/revoke, generación, budgets, scope y fee payer de prueba; integrar UI de permisos. Revisar escenarios A→B→A y fallos tardíos.
- [ ] Implementar replay determinista y keeper permissionless; comprobar gap loss, cap y stale/halt sin pagos incorrectos.
- [ ] Completar SDK BigInt, parity, typed errors y eventos; conectar flujo de wallet y posiciones.
- [ ] Ejecutar adversarial tests, matriz INV-001 a INV-016 y CU measurements; resolver fallos críticos.
- **Salida:** core integrado, risk controls funcionales, replay reproducible y sesión segura o fallback wallet explícito. `feat: enforce oracle health risk tiers and session limits`.

### Gate 4 — Devnet y datos reales (5 dic.)

- [ ] Comprobar faucet, costes de deployment y saldo Devnet; claves independientes y fuera de repo. No comprar SOL ni usar Mainnet.
- [ ] Desplegar build conocido mediante acción autorizada; registrar commit, program ID, explorer links, autoridad y transacciones. Confirmar configuración cluster y program ID en SDK/UI.
- [ ] Seed mercado replay separado y, si es elegible, un mercado live PumpSwap validado. Validar código oficial del pool, layout y fuente con commit/SDK; Helius para lectura, OrbitFlare RPC si acceso real. No fingir profundidad ni graduación.
- [ ] Relay y keeper corriendo localmente, smoke de red, reconexión, confirmación, actualización de UI. Confirmar si live mode puede admitir operaciones con el límite single-source 10x.
- [ ] Probar E2E Devnet: LP/margin, apertura, cierre, retiro, y ejemplos KO/CAP en replay etiquetado cuando se puedan demostrar sin falsear datos. Guardar evidencias en docs.
- [ ] Si Devnet falla por recursos externos, continuar con localnet reproducible, publicar estado y no afirmar deployment; mantener script deploy documentado.
- **Salida:** Devnet smoke verificable o blocker explícito; local E2E debe seguir operativo. `feat: integrate devnet oracle relay and keeper`.

### Gate 5 — Terminal AAA y feature freeze (6 dic.)

- [ ] Completar Trade, Markets, Vaults y Risk; responsive, quote breakdown, KO/CAP, risk explanation y tx explorer.
- [ ] Verificar estados de error, loading, empty, stale/reduce-only, session revoked, insufficient margin, locked LP, incorrect cluster y fallos RPC.
- [ ] Añadir market proposal UI solo si core y pruebas están verdes. No añadir Raydium, bilateral funding, referrals ni extras si compiten con el freeze.
- [ ] Ejecutar Playwright o walkthrough verificable en 1440/390; comprobar accesibilidad, client bundle y ausencia de secrets.
- [ ] Build web final, publicar Vercel solo con autorización y free tier confirmado; confirmar URL sin login de desarrollo, configuración y limitaciones de procesos locales. No asumir Vercel como host de bots persistentes.
- **Salida:** release candidate; congelar funcionalidades el 6 de diciembre, objetivo 20:00 Monterrey. Después, solo fixes, docs, demo y seguridad. `feat: finalize risk-aware trading terminal`.

### Gate 6 — Release, jueces y demo (7 dic.)

- [ ] Ejecutar `pnpm verify`, repetir E2E desde clean checkout y documentación; comparar estado real de cada criterio P0.
- [ ] Revisar invariantes críticas, diffs, licencias, third-party notices y secrets. Si se detecta fallo de custodia/solvencia/permiso, deshabilitar el flujo afectado, corregir y repetir tests. No publicar build inseguro como funcional.
- [ ] Grabar demo corta (objetivo interno 2:30–3:00, confirmar límites reales), con estado de red visible, pruebas reales, explorer links y diferenciador de reservas. Tener video y replay local de respaldo.
- [ ] Preparar README inglés, arquitectura, docs, quickstart, test evidence, risk disclosure, description de contribuciones originales y licencias. Validar URL pública desde navegador no autenticado si posible.
- [ ] Solicitar pruebas Devnet voluntarias a usuarios reales si están disponibles, registrar feedback y métricas genuinas separadas de fixtures. No comprar ni falsificar actividad.
- [ ] Confirmar con usuario branding, nombre del proyecto, equipo, repositorio público, datos de contacto y autorización de envío. No bloquear desarrollo por nombre pendiente; usar descriptor provisional si usuario decide.
- [ ] Preparar y, si autorizado, registrar draft/submission temprano; los cambios permitidos por reglas se pueden completar antes del cierre. Objetivo: tener todo listo al final del 7 dic.
- **Salida:** release candidate reproducible, video y submission packet. `docs: prepare judge-ready release and reproducible demo`.

### Gate 7 — Final submission (8 dic.)

- [ ] Morning smoke: URLs, wallets Devnet, source freshness, keeper, video, repo permissions, program IDs, signatures y pinned commit. No actualizar dependencias ni cambiar arquitectura.
- [ ] Revalidar fecha/hora y campos oficiales de convocatoria. Cierre publicado 16:00 ET = 15:00 Monterrey; objetivo interno **12:00 Monterrey** (3h buffer), no esperar al último minuto.
- [ ] Confirmar con el usuario nombre, equipo y publicación. Enviar únicamente si autorizado y con acceso; si no, entregar texto final y checklist con enlace directo para que el usuario lo haga.
- [ ] Guardar URL/confirmación real del envío y commit exacto si existe. No afirmar submitted si solo se preparó el draft.
- **Salida:** entrega real confirmada o instrucciones accionables de envío manual, con estado honesto de funcionalidades.

### Ruta crítica y contingencias

| Bloqueo | Acción inmediata | Qué no sacrificar |
|---|---|---|
| Upstream no compatible | Terminar spike, scaffold oficial/mínimo | Math propia y tests |
| Toolchain local no disponible | Bootstrap oficial/CI; trabajar math/docs/SDK con interfaces verificables; indicar instalación manual | Evidencia de build real antes de deploy |
| Faucet o RPC insuficiente | Cambiar proveedor permitido, reducir markets/tx, local replay y video | No gastar fondos reales ni inventar Devnet |
| PumpSwap decoding no verificado | Retirar live adapter del release, usar fixture separado | Freshness y validación del oracle |
| Session keys no seguras | Firma wallet por trade, declarar gap | Authority y protección de fondos |
| UI avanzada retrasada | Una terminal funcional, gráfico simple, panel de reservas y estados claros | E2E, quote y error handling |
| Keeper/relay no persistente | Runbook local, replay y video | No simular automatización on-chain |
| Tiempo restante <24h | Freeze inmediato, solo P0 fixes, doc, video y submission | Solvencia, restricciones, licencia, verdad |
| Fallo crítico sin resolver | No habilitar operaciones afectadas; presentar evidencia limitada y limitación | Seguridad y honestidad |

Orden de recortes: Raydium y funding bilateral → rankings/referrals/analytics extras → market factory UI → segundo mercado live → animaciones y vistas secundarias → live relay si no verificable → session UX si insegura (wallet fallback). No recortar long/short, settlement, accounting, price guards, core tests o labeling para maquillar una entrega. El fallback se identifica como tal; no convertir el proyecto en prediction market ni sustituir el motor de payoff acotado por Percolator.

## 15. Paquete de presentación al jurado

Convocatoria oficial: https://hackathons.solana.com/hackathons/perps-and-prediction-markets (consultada 2 dic. 2026). Track principal $50,000 distribuido en seis premios; el sponsor PREDICT exige su pm-AMM como parte central y no es el objetivo de este proyecto. El jurado valora necesidad real, uso razonado de Solana, demo end-to-end y ejecución; código open source permitido con declaración. Cierre 8 dic. 16:00 ET. La convocatoria pide registrarse y enviar al menos un link (GitHub, demo o video); nuestro objetivo es entregar los tres. Verificar formularios y condiciones en la fecha de envío. No inventar criterios, métricas, participaciones ni requisitos. Helius Developer por un mes y OrbitFlare por siete días sujetos a activación real según condiciones publicadas; solicitar lo antes posible si aún falta, sin asumir acceso. No introducir integración sponsor solo por bounty.

README inglés: elevator pitch (una frase), problema, users, what works now, quickstart, public demo, Devnet program ID and explorer, architecture diagram, economic model, risk engine, live vs replay, test commands/results, limitations and trust assumptions, upstream reuse, roadmap, security contact si autorizado. `docs/DEMO.md` incluye setup y reset seguro de fixture, versiones y comandos. `docs/THIRD_PARTY_NOTICES.md` o `THIRD_PARTY_NOTICES.md` raíz con source, pinned SHA, license, original files, modifications, notices y contribution split. `docs/SUBMISSION.md`: nombre pendiente, descripción 1 línea, descripción larga, track, repo URL, demo URL, video URL, actual program ID, build SHA, source/fixture disclosure, team/contact pendientes y checklist. Evitar duplicación de documentos desactualizados; enlazar evidencia.

Pitch provisional en inglés (ajustar al estado real): “A risk-adaptive, bounded-payoff derivatives protocol for Solana's long-tail assets. Isolated SOL vaults reserve each position's maximum profit upfront, while market-specific risk rules determine which leveraged trades are admissible.” No decir que elimina riesgo LP ni que todos los assets tienen 100x; no decir completely permissionless mientras activación sea autorizada; no decir non-custodial/trustless sin matizar el programa, upgrade y relay. La ventaja Solana: transacciones rápidas verificables, cuentas segregadas, SDK composable y settlement permissionless, con mediciones reales si se obtienen.

Storyboard (usar solo lo implementado): 0:00–0:25 problema de mercados long-tail sin acceso a derivados; 0:25–0:55 vault y mercado elegible con fondos Devnet; 0:55–1:25 quote y operación con sesión autorizada (si funcional), reserva aumenta y firma; 1:25–2:05 stress replay claramente etiquetado, disminución de tier o rechazo de apertura, LP locked, stale/recovery; 2:05–2:40 KO/CAP y settlement con balances comprobables; 2:40–3:00 arquitectura, limitaciones y plan comercial. Demostrar al menos una operación de principio a fin sin cortes que oculten el proceso; video puede editarse por claridad y señalar pasos acelerados. Mostrar un caso de rechazo real y un caso de settlement real. Comparar contra modelo sin reservas usando números ilustrativos, no afirmar ventaja empírica no medida. Si 100x solo está habilitado en fixture, mostrar etiqueta explícita. En caso de UI live inaccesible, video + repo + local demo son respaldo, no fingir que el enlace funciona.

Validación comercial: identificar traders long-tail y LP como dos usuarios distintos, explicar por qué querrían usarlo y qué incentivos/riesgos enfrentan; recoger feedback voluntario de testers Devnet si posible. Métricas reales: wallets de test distintas, confirmed transactions, operación completada, feedback, fees de prueba, tiempos observados; distinguir script wallets y testers humanos, no equiparar Devnet activity con tracción Mainnet. Monetización por fees de trading como hipótesis, LP PnL y selección adversa como riesgo. No forecast de ingresos presentado como actual. Mainnet requiere auditoría, oracle descentralizado o trust model defendible, legal/regulatory review, stress/liquidity calibration, liveness/redemption model y governance. El hackathon no autoriza custodia de capital real.

## 16. Entrega inmediata a Codex

Empieza ahora por inspeccionar el repositorio y ejecutar Gate 0. Lee este documento completo y el estado existente. Crea o actualiza el plan y el registro persistente; no generes otro plan genérico sin tocar archivos. Haz scaffold, verifica versiones y ejecuta la prueba mínima; realiza la revisión de reutilización acotada. Si los prerequisitos están disponibles, avanza a Gate 1 en la misma sesión y deja math/fixtures/tests ejecutables. No intentar construir todo en un único cambio gigante ni pedir al usuario que apruebe cada archivo. Resuelve los problemas que puedas; si un blocker externo impide un paso, continúa por el carril independiente y registra exactamente qué necesita hacer el usuario. No te atribuyas un build, test, deployment, commit, push o submission no observado.

Al concluir cada sesión reporta en español, de forma concisa: **entregable real**, **gate alcanzado**, **archivos principales**, **comandos y resultados**, **invariantes verificadas**, **blockers y riesgos**, **decisiones relevantes**, **siguiente unidad de trabajo**. Actualiza STATUS.md antes de salir. Si todos los gates están verdes, preparar release y submission siguiendo autorizaciones. No sustituir código por promesas. El objetivo final no es una gran cantidad de features, sino un protocolo con una vertical financiera demostrable, una experiencia de usuario sobresaliente y un jurado capaz de reproducir las pruebas.

Fuentes operativas adicionales (revalidar antes de usar):
- https://developers.openai.com/codex/guides/agents-md — instrucciones persistentes del repositorio.
- https://developers.openai.com/cookbook/articles/codex_exec_plans — planes de ejecución para tareas extensas.
- https://hackathons.solana.com/hackathons/perps-and-prediction-markets — reglas, plazos, infraestructura y entrega.
- https://solana.com/developers/templates/nextjs-anchor — scaffold candidato.
- https://www.anchor-lang.com/docs/testing/litesvm — testing candidato.

Fin del master prompt. La presente especificación no afirma que se haya implementado, compilado, desplegado ni auditado el protocolo.
