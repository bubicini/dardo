# Gate 4C preparado · 2 dic. 2026

Base `8f20caf`. El Product Owner confirmó sincronización, setup con pnpm 10.33.0 y comprobaciones autenticadas HTTPS y WSS de Helius en las dos redes desde Codespaces. La custodia y los respaldos siguen en Codespaces. El trabajo de Gate 4C utilizó únicamente RPC público para sus comprobaciones independientes.

## Mercado candidato

| Candidato | Validación pública | Profundidad conservadora |
|---|---|---:|
| TROLL/SOL | Migración Pump confirmada en el slot 334769623. Pool canónico `4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama`. Snapshot coherente en el slot 476725978. | 60.970875553 SOL |
| NEET/SOL | Migración Pump confirmada en el slot 336137441. Pool canónico `5wNu5QhdpRGrL37ffcd6TMMqZugQgxwafgz477rShtHy`. Snapshot coherente en el slot 476725981. | 43.354558090 SOL |

TROLL/SOL es el primer candidato. El snapshot validó mints, propietarios, decimales, reservas y la graduación; sus reservas brutas fueron 41248659158934 unidades base y 13291451055214 lamports. El precio entero fue 322227155510974 con escala 10¹⁸. El muestreo público produjo 60 observaciones válidas y hasta 137 s consecutivos según los límites de separación. La mejor ventana de 137 s empezó en el slot 476725603 y registró cambios de hasta 1 bps entre muestras. La volatilidad y cobertura de 300 s quedan pendientes del preflight en Codespaces. El smoke usa 5x y la fuente única conserva el tope de 10x. [Migración TROLL](https://explorer.solana.com/tx/3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ) · [Migración NEET](https://explorer.solana.com/tx/3fH4mMhgC98FfQeDDthHTxHRt12U9NUHHyUcVzTbFhjsWANVd6bhjJRBvo93c49tXKTQKuCWgoFBRCnun1KPciS4)

## Artefactos y costes

| Comprobación | Resultado |
|---|---|
| Program ID | `GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM` |
| Upgrade authority prevista | `EE3vCjeEFtNjWvVsBMtY7CLrVpptC91WeYGaMTZNfioP` |
| Binario predeterminado, 730088 B | `6a658dae2d0951b054a050db5acd917b733edd7a81161b4c23b289a4425c2940` |
| IDL | `7531598cd62ac7751349044762b3661103d73affce2bcc14a5b5b405afc6a34a` |
| Devnet, slot 528805463 | Program y ProgramData ausentes. Deployer 3 SOL. Las otras cinco autoridades tenían saldo cero. |
| Renta estimada en Devnet | Programa 422300 lamports, ProgramData 1880422075, cuentas de demo 11788350. El buffer se reutiliza para financiar ProgramData al finalizar. |
| Presupuesto total estimado | 2.036632725 SOL Devnet, incluidos 0.062 SOL para autoridades, 0.052 SOL para demo y 0.03 SOL para comisiones. Fondeo adicional estimado 0 SOL. El preflight actualiza la estimación. |

## Verificación

- Pruebas locales: `pnpm verify` PASS con 13 pruebas de live, SBF predeterminado y de fixtures, LiteSVM, Agave y Playwright. Se rechazan binario experimental, autoridad incorrecta, estado parcial desconocido, envío a Mainnet y series sin cobertura suficiente.
- Devnet: comprobaciones públicas de solo lectura. Preflight autenticado, despliegue, activación, smoke y cualquier settlement real permanecen pendientes.
- Operación en Codespaces y comandos en [Gate 4 operations](../GATE4_OPERATIONS.md).
