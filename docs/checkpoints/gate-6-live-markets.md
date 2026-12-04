# Gate 6 · Native markets

Rama `review/gate6-live-markets` desde `f6526dc3e33e8ca4b4fbdffb569533471229cb5b`. Continuidad `cd315cc058b1`. El checkpoint recuperable anterior a la integración final es `d4ecc1bd0c32392881c2014efc7fe7d1ce20bd05`. El candidato de esta entrega es el commit que contiene este documento.

**Aceptación pendiente de lecturas reales en Mainnet.** La configuración publicada de Cloud `cecfgver_6b128251b89c819d9776e3e63f3b0d7a` está disponible para tareas nuevas. Este ejecutor conserva `cecfgver_6b1022f17330819dab326c143de56cf3`, cuyo único dominio personalizado habilitado es `devnet.helius-rpc.com`. La comprobación en un proceso nuevo devolvió `HELIUS_API_KEY=absent`. El acceso sin clave a `mainnet.helius-rpc.com` terminó con `curl: (56) CONNECT tunnel failed, response 403`. Ninguna llamada llegó al proveedor durante ese intento. Consumo real de Gate 6, cobertura OHLCV real, bytes WSS, huellas actuales de programas y verificación del decodificador sobre recibos reales quedan pendientes.

## Arquitectura y límites

- `services/market-data` valida graduaciones de Pump.fun, PDAs de pools SOL canónicos, estado de mints SPL y reservas en blockchains de Mainnet. Lee Metaplex en cadena y usa un icono tipográfico cuando falta metadata. El catálogo se identifica por mint, persiste en SQLite WAL y está acotado a 128 entradas. Una graduación detectada se revalida antes de incorporarla. La búsqueda de un mint no indexado escanea hasta 36 firmas de su pool y tiene límites de concurrencia, caché negativa y control de acceso privado.
- El decodificador enlaza los eventos de swaps exitosos al CPI autenticado por PumpSwap, a las cuentas esperadas y al orden de firmas del bloque finalizado. Conserva eventos, cursores de recuperación y las seis granularidades en SQLite. Agrega precios, extremos y volumen con enteros, usando la cantidad SOL bruta del swap antes de comisiones por separado. Conserva huecos y obtiene el precio spot de una ejecución real verificada. El volumen y el cambio de 24 h requieren cobertura continua y un precio de referencia observado. El precio de reservas y su profundidad se leen por separado de las ejecuciones.
- Una conexión WSS opcional filtrada por el pool canónico TROLL despierta la reconciliación HTTP finalizada. Los suscriptores comparten caché, instantáneas y deltas SSE. El servicio permite 256 conexiones SSE, corta consumidores lentos y sigue una cola de hasta ocho mints de observación con rotación presupuestada. TROLL tiene prioridad. La cobertura inicial toma hasta 12 firmas y la recuperación retrocede por páginas. El historial anterior a la revisión de PumpSwap aprobada queda fuera de cobertura. Los pools con extensiones o modos de reservas sin validar quedan fuera del catálogo.
- TradingView Lightweight Charts `5.0.9` muestra velas, volumen, UTC, crosshair, niveles de posiciones verificadas de la wallet activa y estados de conexión. El catálogo y los gráficos de otros mints no traen posiciones, historial ni ticket de TROLL. Las capturas llevan una marca de fixture local y muestran una conexión SSE simulada que se cierra tras la primera instantánea. [Licencia y atribución](https://github.com/tradingview/lightweight-charts/tree/v5.0.9)
- El oráculo autenticado existente conserva la autoridad de ejecución. El gateway suspende nuevas aperturas ante fallo de compatibilidad, ausencia de cobertura reciente o reserva de créditos insuficiente. Lo comprueba en ambas simulaciones y al enviar. Los cierres continúan bajo las garantías vigentes del contrato y los controles de Gate 5F. El relay exige pines al iniciar y comprueba la fuente antes de cada ciclo y publicación. El ensayo usó LiteSVM sin enviar transacciones a un RPC real.
- La monitorización comprueba loader, ProgramData, slot de despliegue, autoridad, versión de IDL y SHA-256 del payload desde el byte 45 de ProgramData, incluido el padding. El payload entero se descarga en la primera verificación del proceso y las comprobaciones regulares leen 45 bytes por cuenta. Ante cambios conserva el historial y suspende la fuente. La prueba en sombra usa una base de mercado en memoria y contabiliza las solicitudes en el presupuesto compartido. La activación de pines exige revisión del owner.

| IDL oficial fijado en `e244b35ba70864c029411e81ed1bbd4dee4d2926` | SHA-256 de la revisión |
| --- | --- |
| Pump | `a6c28543705f154d55215f6b12ecebdd1208bde6b68ea3b0dd30021b522a09c7` |
| PumpSwap | `b7d8c57a4d9c4dd0109a9ab893052352333252d4eedced10ac091d4d66cab89b` |

[IDL oficiales](https://github.com/pump-fun/pump-public-docs/tree/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl) · [Loader actualizable de Solana](https://solana.com/docs/core/programs/program-deployment)

TROLL/SOL es la semilla inicial, con mint `5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2` y PDA `4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama`. El checkpoint previo de Gate 4C registró su migración en el slot `334769623` y reservas en el slot `476725978`. Son evidencias históricas. La cantidad de tokens redescubiertos y de intervalos con swaps reales en Gate 6 sigue sin medir. [Gate 4C](gate-4c-prepared.md) · [Recibo de la migración](https://explorer.solana.com/tx/3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ)

## Helius y operación

El plan Developer documenta 10 millones de créditos por ciclo, RPC general 50/s, envíos 5/s, `getProgramAccounts` 25/s y DAS/Enhanced 10/s. Los límites locales compartidos son 40/4/20/8 por segundo, con reserva para tareas de prioridad crítica y degradación antes de agotar el saldo. Se usa 1 crédito por RPC estándar, 10 por `getProgramAccounts`, 1 por su versión paginada V2, 10 por DAS/Enhanced y estimación conservadora por tamaño de página de `getTransactionsForAddress`. El streaming contabiliza bytes sin compresión con la tarifa documentada de 20 créditos/MB y redondeo conservador por trama. WSS estándar es la ruta prevista, con un filtro de cuenta por suscripción. Estas son capacidades documentadas. Falta confirmar uso real en el proyecto. [Planes](https://www.helius.dev/pricing) · [Límites](https://www.helius.dev/docs/billing/rate-limits) · [Créditos](https://www.helius.dev/docs/billing/credits) · [WebSockets](https://www.helius.dev/blog/laserstream-websockets)

El baseline facilitado por el owner es 48,758 consumidos y 9,951,242 restantes, en el ciclo del 3 de diciembre de 2026 al 3 de enero de 2027. Autoscaling desactivado y límite adicional $0. Los servicios de un host deben compartir el mismo `DARDO_HELIUS_BUDGET_DB` en disco local. `market:reconcile` incorpora una lectura de consumo del dashboard y conserva los eventos recientes para evitar descontar de más si el dashboard va retrasado. La proyección, el uso reciente y los avisos de 70/85/95 % se consultan en los reportes del worker. Un despliegue con réplicas en varios hosts necesita un coordinador transaccional compartido y validación de las cuotas del proyecto antes de exposición pública.

## Verificación local ejecutada

| Comprobación | Resultado |
| --- | --- |
| `pnpm typecheck` y `pnpm build:web` | Correctos. La ruta de terminal compiló en 329 kB de JS inicial. |
| `pnpm test:market` | 8/8. Recibos sintetizados con el layout oficial, CPI y multihop, migración, reinicio, duplicados, desorden, huecos y recuperación, pin y cambio de slot, 429, cuotas y fanout. |
| Proxy Next.js con worker SQLite en loopback | Estado fail-closed, catálogo, OHLCV, primer frame SSE y cancelación verificados. |
| `pnpm test:terminal-rpc` | 13/13. Se detuvieron aperturas en las dos simulaciones y al enviar con fallo sobrevenido de la fuente. Se conservaron salidas válidas. |
| `node --test tests/fixtures/{signing,terminal}.test.mjs` | 117/117. Casos positivos y negativos de Phantom y Solflare, Lighthouse, límites y conciliación. |
| Chromium y LiteSVM | Nueve casos distintos aprobados. Phantom y Solflare por separado en observación por mint, apertura, recepción del wire inmutable y cambio de granularidad; ambos con Lighthouse, rechazo y recuperación. También se probó el cambio de wallet durante una interrupción. Los dos casos nuevos se confirmaron de nuevo tras el ajuste de las capturas. |
| `pnpm test:live` | 33/34 en el árbol principal. El preflight busca el ELF anterior `d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9` en una ruta que contiene el candidato `af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b`. La misma prueba pasó 1/1 en un directorio aislado con el ELF anterior y el mismo IDL. El ELF Lighthouse reutilizado tiene SHA-256 `a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb`. |

Chromium bloqueó todas las solicitudes de origen externo durante los casos nuevos. La terminal consultó datos fixtures por la misma API local, buscó por mint dos tokens con ticker `TROLL`, cambió entre seis intervalos y ejecutó con LiteSVM por wallet. Se registraron cero intentos de solicitudes externas. La prueba de fuente independiente verificó el descubrimiento con respuestas RPC controladas. La evidencia de descubrimiento Mainnet sin agregadores requiere el preflight pendiente.

| Carga controlada | Caché p50 / p95 | Distribución p50 / p95 | Diferencia de heap durante ráfaga |
| --- | ---: | ---: | ---: |
| 100 espectadores SSE | 0.70 / 1.38 ms | 45.27 / 46.44 ms | 2,270,272 B |
| 250 espectadores SSE | 0.55 / 0.89 ms | 51.98 / 53.40 ms | 9,004,264 B |

Cada prueba hizo 40 lecturas locales de caché y una actualización a todos los espectadores. Se observaron dos cálculos de instantánea por grupo, cero llamadas upstream y cero rechazos o caídas inesperados. La variación de heap mide una ráfaga, no la estabilidad de larga duración. En el gateway separado se midieron 12 simulaciones concurrentes, seis firmadas y seis sin firmar, p50 88.15 ms y p95 145.13 ms, con upstream fixture. La prueba comprueba validación y distribución local. El rendimiento de proveedor y la capacidad de envíos reales quedan por verificar.

El caso local de presupuesto registró 68 solicitudes y 323 créditos estimados, incluidos 125,000 bytes WSS simulados, antes de inyectar un 429. El escenario RPC agregó una consulta de génesis y una respuesta 429. Dos clientes compartieron esa última solicitud y el circuito rechazó el intento siguiente antes de salir. Son cifras del fixture, sin cobros ni tráfico real.

[Captura desktop con Phantom](gate-6-captures/desktop-1440.png) · [Captura mobile con Solflare](gate-6-captures/mobile-390.png)

## Preflight del owner en el entorno actualizado

Este preflight usa únicamente operaciones RPC de lectura. Inyecta `HELIUS_API_KEY` como secreto desde Cloud. No se requieren claves de Solana. Corre desde el checkout de esta rama.

```bash
set +x
set -eu
test -n "${HELIUS_API_KEY:-}"
mkdir -p .dardo-data
export DARDO_HELIUS_BUDGET_DB="$PWD/.dardo-data/helius.sqlite"
export DARDO_MARKET_DB="$PWD/.dardo-data/market-preflight.sqlite"
pnpm --silent market:fingerprint > .dardo-data/pump-fingerprint.json
jq -e '.result.revisions | map({key: .program, value: .}) | from_entries' \
  .dardo-data/pump-fingerprint.json > .dardo-data/pins.candidate.json
DARDO_SOURCE_SHADOW_PINS="$PWD/.dardo-data/pins.candidate.json" pnpm --silent market:shadow
```

Con el fingerprint contrastado, el owner revisa ProgramData, slots, autoridad, hashes y layout observable antes de aprobar esos pines. `market:shadow` verifica sólo su muestra en memoria. Tras aprobación, se puede usar `DARDO_SOURCE_PINS=/ruta/al/pin-aprobado.json pnpm market:check` para persistir el preflight, y `pnpm market:reconcile CONSUMO_ENTERO FECHA_ISO_UTC` para registrar un consumo de dashboard observado. Conservar las salidas estructuradas con el contexto finalizado, cobertura, mercado y consumo estimado. Antes de aceptación falta validar recibos positivos y negativos de Mainnet, al menos una ventana de recuperación real, cuotas y WSS del proveedor.

No se inició CI, se desplegó, se fusionó código a main ni se realizaron escrituras en Devnet o Mainnet. El árbol no cambia el contrato, el IDL de Dardo ni los límites financieros.

## Gate 6 FINAL · motor nativo multimercado

Base `bfa817c502910fadee44053f9a8d9cd3b470a46e`. Los recibos del handoff fijan la aritmética de exact-input y el resultado esperado de la venta con buyback. La prueba local reconstruye sólo los importes entregados en una estructura de test. La firma, la instrucción padre y cada transferencia real de la venta se comprueban en Codespaces. [Handoff exacto](https://github.com/bubicini/dardo/blob/6fae9ded23ea60e083129ec2c842a828bc7de5c1/DARDO_CONTINUIDAD.md)

- Las seis instrucciones directas se distinguen por discriminador. La revisión observada admite el sufijo de 89 bytes con reconciliación de argumentos, evento y transferencias SPL/Token-2022 de la misma invocación, incluso bajo un router. Los ocho bytes fuera del IDL se dejan opacos. El precio y volumen usan el bruto en WSOL antes de comisiones. El buyback se valida contra la cuenta indicada y los débitos de la bóveda se distinguen de las comisiones retenidas. El multihop nativo de 89 bytes y los modos de pool no verificados quedan fuera de cobertura con error explícito. Una nueva revisión exige revisión del adaptador. [IDL fijado](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump_amm.json) · [Instrucciones de PumpSwap v2](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/PUMP_SWAP_TRADE_V2.md) · [SDK oficial 2.1.0](https://www.npmjs.com/package/@pump-fun/pump-swap-sdk/v/2.1.0)
- La paginación persistente recorre el historial de la autoridad de migración observada. La consulta exacta usa la autoridad canónica de cada mint y evita leer el historial de trading del pool. Admite el mint SPL clásico y Token-2022 con MetadataPointer o TokenMetadata en el mint e ImmutableOwner en la bóveda. Se rechazan individualmente extensiones que alteren transferencias, saldos, estado o autoridad, incluidas tasas, hooks, delegados permanentes, pausa y congelación. La metadata externa al mint puede quedar sin resolver. Las ventanas históricas quedan acotadas por la revisión aprobada y el catálogo puede tardar en cubrir migraciones antiguas.
- SQLite conserva evidencias de migración, actividad, swaps, velas y cursores por mint. Es una instalación de un worker por host, con un gobernador de Helius compartido por los consumidores locales. La demanda mantiene hasta ocho mercados observados y el worker usa una única suscripción WSS opcional con sondeo de respaldo. Prioriza datos recientes, reparte backfill por mercado y entrega volumen de 24 h únicamente con cobertura respaldada. El catálogo admite `offset` y la API de datos admite `history=1&mint=…` para las últimas 100 operaciones dentro del límite `through` de slot. Las velas y el historial ahora se derivan de una contabilidad distinta. Para activar este candidato con una base generada por el decoder anterior, usa una ruta nueva de `DARDO_MARKET_DB` y conserva esa base como evidencia.
- La descripción de mercado descubierto y los datos de observación tienen estados propios. La elegibilidad requiere oráculo autenticado y fresco, profundidad operable, medición de volatilidad y controles de manipulación. La ejecución requiere además registro Devnet del mismo mint/pool, LP, solvencia, OI, límites, keeper y validación de rutas de firma e historial por mercado. TROLL es el único mercado con registro evidenciado. El tope single-source vigente es 10x. Los niveles 25x, 50x y 100x requieren evidencia de fuentes independientes, manipulación, liquidación y solvencia, y revisión del contrato si se necesita algún cambio. También quedan pendientes la coordinación de cuotas para varios hosts y el indexador completo del ciclo de vida de Dardo.

### Aceptación de solo lectura en Codespaces

En `review/gate6-live-markets` actualizada, usa el secreto `HELIUS_API_KEY` existente y el mismo archivo de presupuesto `DARDO_HELIUS_BUDGET_DB`. Si no está exportado, apunta al `.dardo-data/helius.sqlite` ya usado. El script utiliza `.dardo-data/pins.candidate.json` o la ruta exportada en `DARDO_SOURCE_SHADOW_PINS`.

```bash
NODE_USE_ENV_PROXY=1 node services/market-data/diagnose-mainnet.mjs
```

El comando usa un máximo de 240 intentos RPC estándar sobre el medidor existente. Revalida los pines, contrasta los cuatro recibos y rechaza una copia alterada, prueba TROLL por autoridad con la migración fuera de las últimas 37 firmas del pool, avanza el catálogo histórico y verifica velas, reservas, historial y persistencia de tres mercados distintos. Selecciona una graduación reciente y un Token-2022 compatible de la muestra acotada. `DARDO_GATE6_OLD_MINT` permite añadir un segundo mint antiguo. La muestra puede resultar inconclusa si faltan graduaciones, actividad o extensiones compatibles. Revisa `ACCEPTANCE` y `USAGE_ESTIMATE`. El comando conserva el presupuesto compartido, usa SQLite temporal y no requiere tocar los procesos de trading. La prueba WSS queda respaldada por el recibo anterior del owner, con fanout y recuperación verificados localmente. [Evidencia WSS y alcance previo](https://github.com/bubicini/dardo/blob/6fae9ded23ea60e083129ec2c842a828bc7de5c1/DARDO_CONTINUIDAD.md#latest-delta--partial-real-acceptance-owner-requires-actual-reusable-multi-market-support)

## 2026-12-04 — Gate 6A: aceptación acumulada del motor nativo (PASS, alcance acotado)

Esta sección sustituye las afirmaciones anteriores de aceptación real pendiente en este documento. No sustituye los requisitos de ejecución, seguridad o entrega. El árbol de código aceptado es [`86e637d`](https://github.com/bubicini/dardo/commit/86e637d8e0a8cd6ddf00cdf9db4c66dccf24e918). Evidencia de terminal Codespaces del owner; no se consultó independientemente el RPC desde el supervisor.

| Evidencia | Resultado |
| --- | --- |
| 29 pruebas focalizadas de market-data y live, incluyendo oráculo y keeper | 29/29 PASS en 2.627 s |
| Huellas finalizadas Pump/PumpSwap | Estables; contexto 477378471, deployment slots 474715515/471854493 |
| Búsqueda TROLL sin semilla y descubrimiento reciente/histórico | PASS en 1c39c23; diez pruebas de migración, siete mercados compatibles, tres en cuarentena |
| Cuatro recibos de swaps Mainnet y negativo manipulado | PASS en 1c39c23; importes CPI exactos |
| Tres series originales TROLL, MUSK, DOF; dos Token-2022 | PASS en ab4c2e5; sincronización sin fallos, SQLite reopen equality |
| Recibo boost histórico DOF, reconciliación y mutación real | PASS en 86e637d |
| Deduplicación del recibo histórico después de reiniciar SQLite | PASS en 86e637d; una operación y una vela, sin afirmar cobertura continua |

Recibo [3gT6w4Xj…](https://explorer.solana.com/tx/3gT6w4XjH297gSohtZ2XnUsUhbCVrwUS8rr79zUJMnzAfn8VwqNwa9TEjYtk5hoVNemEfjNhBr9PDW8bMfYyLxcE), slot 477364763, ordinal 300, outer2/inner2: 766048280 lamports WSOL, 3231843657 unidades base, precio entero 237031354638947. La tercera CPI es CloseAccount de la bóveda boost agotada (inner4, opcode9), no altera reservas del pool. El evento secundario es buy_exact_quote_in; la clasificación sigue boost-buy-burn y no se atribuye a financiación del usuario. Resultado accepted=true, originalResolved=true, mutationRejected=true, persistedOnce=true, historyClaimed=false. El JSON imprime kind=boost-buy-burn porque el payload sobrescribe el nombre del mensaje RECEIPT_ACCEPTANCE; no es un fallo de las comprobaciones. 20 RPC/20 créditos estimados; saldo 9950458 según medidor local, no dashboard.

La aprobación es acumulada de los ensayos indicados, no un único resultado 14/14 de diagnose-mainnet. No se certifica historial completo de 24h, catálogo exhaustivo, modalidades mayhem/cashback/holder no verificadas, multihop nativo de 89 bytes, estabilidad de larga duración, ejecución multimercado ni producción. La aprobación de pines de producción no está concedida por este checkpoint; mantener fail-closed. La siguiente prioridad es Gate 6B, admisión y ejecución aisladas por mercado, seguida de servicio público, indexador de ciclo de vida, QA y entrega. No repetir los diagnósticos anteriores sin regresión específica. Mantener R07 y máximo single-source 10x; 25/50/100x siguen fuera de ejecución real sin evidencia y autorización separadas.

El [checkpoint de Gate 6B](gate-6b-dynamic-execution.md) registra la ejecución aislada local, la búsqueda acotada de un segundo mercado y la secuencia de activación Devnet.
