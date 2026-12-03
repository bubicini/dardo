# Dardo Gate 4 operations

## Codespaces

Open `bubicini/dardo` on `main`, use Node.js 24 and run:

```bash
git pull --ff-only
bash scripts/codespaces-live-setup.sh
node services/live/cli.mjs check
```

The final command reads `HELIUS_API_KEY` from Codespaces Secrets and checks
the full genesis hash and an authenticated WSS subscription for each network.
Its output contains no credential, URL query or signing key. It performs no
writes. The two endpoints are `mainnet.helius-rpc.com` and
`devnet.helius-rpc.com` over HTTPS and WSS. No OrbitFlare account is needed.
The SSH and Devnet custody steps reported by the owner remain in Codespaces.

## Read-only discovery

`node services/live/cli.mjs discover MINT MIGRATE_SIGNATURE` reads and
validates a proposed source. The signature is optional when the creation
transaction falls within the bounded three-page lookup. Supply the confirmed
Pump migration signature for older active pools. A discovery pass is an
initial structural, age and depth screen. Activation also requires the
authenticated runtime feed and projected on-chain risk checks.

The adapter derives the Pump migration authority, canonical index-zero
PumpSwap pool and both ATAs. It requires a successful top-level migration
that created the canonical pool. It validates the account owner, discriminator,
mint decimals, initialized legacy SPL Token accounts, vault ownership, native
SOL backing and enabled pool configuration in one confirmed account snapshot.
Token-2022, boost and special fee modes are outside the supported subset.
Unknown nonzero layout extensions fail closed.

Spot uses the signed effective quote reserve from the pinned upstream layout.
Depth is 49 bps of the lesser of effective quote reserve and physical quote
net of accrued fees. This floors both fee-free one-percent constant-product
moves and avoids counting accrued fees or artificial inventory as executable
depth. Volatility is the rounded-up consecutive observed deviation. The
on-chain ring independently measures volatility over its window. The source
creation time comes from the verified transaction, and observation time comes
from the block time of the snapshot slot.

References pinned to `e244b35ba70864c029411e81ed1bbd4dee4d2926`

- [Pump migration IDL](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump.json)
- [PumpSwap layout and pricing](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/PUMP_SWAP_README.md)
- [PumpSwap v2 fees](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/docs/instructions/PUMP_SWAP_TRADE_V2.md)

## Runtime after Gate 4C approval

After Devnet deploy and market registration, run one command per terminal:

```text
node services/live/cli.mjs relay MINT MIGRATE_SIGNATURE
node services/live/cli.mjs keeper MINT
```

The relay checks the registry against the creation proof and known independent
publisher. A WSS vault subscription gives a slot hint. HTTPS polling continues
during disconnects and confirms every multi-account snapshot. The relay reads
the current Devnet feed before publishing so duplicate slots, time regressions
and pending confirmations do not generate fresh sequence numbers. Invalid
snapshots are skipped and the existing on-chain freshness gate expires them.

The keeper binds to the same registered Devnet market, checks the separate
keeper key, reconciles confirmed market-book logs in a bounded window, and
simulates every candidate settlement before signing and sending to Devnet.
The startup window covers up to four pages of 24 signatures. Beyond that
budget the process reports degraded health, preserves its cursor and requires
a separately reconciled starting history. Both loops emit an ISO timestamp,
status, retry interval or last success and apply bounded backoff. Codespaces
must stay running for these processes. Operational signers are verified
against the approved public addresses. The script reads only the oracle or
keeper role key from `~/.dardo-custody/`.

All business writes are Devnet-only. Mainnet is used solely for PumpSwap
reads. Mark-at-settlement remains enforced by the program, and single-source
live leverage is capped at 10x.

## Approved public identities

| Role | Public key |
|---|---|
| Program | `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM` |
| Deployer | `48gi3rNsiAMM5oSX1erpoYGfjeeD4KxBvumNNiLHJQFh` |
| Upgrade | `EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP` |
| Admin | `3eB9UaVLQHpkDYBp86WAXwJT9dSSZ8oFcmdV5wRWmTMs` |
| Risk | `HzTX6vASV7fDxco7Xao6uvcCQszApWtnGXGZbYAadJmx` |
| Oracle | `d3at7TwCocq3EnkvERgoSpxwZUiQUwuXSnNaZx6HWKh` |
| Keeper | `C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ` |
## Gate 4C desde Codespaces

En la terminal del repositorio, sincroniza y ejecuta el preflight. Puede tardar varios minutos por la ventana continua de 300 s. Imprime costes, saldos, hashes y cobertura. La ejecución correcta termina con `"preflight":"pass"`.

```bash
git pull --ff-only && bash scripts/gate4c.sh preflight
```

Se usan Node.js 24, pnpm 10.33.0, Rust y age. Si falta el binario, el script instala el toolchain de Solana fijado y compila el binario predeterminado. Exige los checksums revisados y los seis keypairs ya custodiados. El directorio de custodia debe tener permiso 700 y los archivos de claves permiso 600. La clave de programa recuperada se usa solo dentro de un directorio temporal privado.

Tras aprobar el preflight, ejecuta el despliegue y guarda el comprobante público. El RPC de despliegue es el público de Devnet. Si interrumpe la carga, no repitas el despliegue sin conciliar el estado. Ejecuta `bash scripts/gate4c.sh status`: verifica el artefacto y las autoridades, consulta por Helius Devnet el programa, ProgramData, buffer administrado y saldos, y no envía transacciones ni repite el muestreo de cinco minutos. El límite de la carga CLI es 15 minutos; un timeout no demuestra que la transacción haya fallado. Si el programa coincide, recupera el recibo; si el buffer es parcial y coincide con el artefacto y autoridad, revisa el presupuesto restante antes de reintentar. Si el estado no coincide, detente. Conserva su keypair privado en la custodia para reintentar con el mismo buffer. El script bloquea cuentas existentes que difieran del artefacto o la autoridad revisados.

```bash
bash scripts/gate4c.sh deploy --confirm
```

Con el despliegue confirmado, ejecuta la inicialización y el smoke. El deployer actúa como LP y trader de demostración. Oracle y keeper mantienen sus propias autoridades. El smoke hace una apertura 5x y un cierre voluntario con reservas y payout verificados. El keeper se ejecuta por separado cuando corresponda y requiere un KO o CAP real para producir un comprobante de settlement.

```bash
bash scripts/gate4c.sh smoke --confirm
```

El smoke puede detenerse por pérdida de cobertura, discrepancia de precio, cambios de secuencia o restricciones de riesgo. Vuelve a ejecutarlo tras revisar las firmas confirmadas. El comando concilia el estado existente antes de continuar. Comparte únicamente las salidas públicas de preflight y transacciones. La publicación en Devnet conserva mark-at-settlement.

## Recovery of funded buffer after public CLI upload failure
After a second public CLI failure, use the explicit recovery path instead of another parallel CLI upload. `bash scripts/gate4c.sh status` now reports verified and pending 900-byte chunks. `bash scripts/gate4c.sh resume --confirm` first reconciles the reviewed artifacts, Devnet genesis, roles, existing buffer and balance. It requires an existing funded compatible buffer; if the reviewed program is already deployed it retrieves the receipt. Otherwise it writes only differing chunks with the approved payer and buffer authority, at least 1250 ms between submissions, in groups of up to 12. The RPC rebroadcasts identical signed transactions until expiry. Recovery waits for the prior validity window to expire, reads the buffer again, and waits for confirmed signatures or finalized height beyond the current lastValidBlockHeight. It checks the actual bytes after each group and re-signs missing writes only after expiry, with at most three attempts per group. A transport error or unresolved expiry stops the process; no blind retry. Fixed experimental priority price 100000 microLamports/CU and conservative Devnet fee reservation are checked before upload. It re-reads and compares every byte, then uses pinned Agave CLI to finalize the existing verified buffer with a temporary mode-600 Helius Devnet config, removed with the temporary program key directory. No raw stderr or RPC credentials printed; diagnostics use fixed categories. Never run another uploader concurrently. On error, stop and reconcile before retry. No new buffer, contract change, paid plan or mainnet writes. Isolated helper tests passed 5/5; actual network recovery and final CLI config path not yet exercised. See Solana CLI v2.3.13 program.rs and Helius rate limits (free sendTransaction 1/s).

Confirmation helper: seven isolated tests passed for late confirmations, expiry, unresolved timeout, rejected writes and missing-byte reconciliation. Integrated network flow, packet serialization with actual web3 dependency and finalization are not yet validated. If no further progress after this bounded recovery, stop and escalate to Codex for full integration/Devnet diagnostics; do not continue blind retries.
