# Cómo comenzar con Codex

1. Abre en Codex el directorio del repositorio que deseas utilizar. Si está vacío, está bien; no necesitas crear Anchor ni Next.js manualmente.
2. Copia los archivos de este paquete en la raíz del repo. Si ya existe `AGENTS.md` o un registro de trabajo, integra las instrucciones sin sobrescribir cambios ajenos. `reference/` contiene la base matemática Python de la V2; no contiene un programa desplegable.
3. Envíale este mensaje a Codex:

> Lee AGENTS.md, MASTER_PROMPT_V2_CODEX.md, PLAN_EJECUCION.md y STATUS.md completos. Son las instrucciones del proyecto. Ejecuta Gate 0 ahora: inspecciona el repo y la toolchain, prepara el scaffold seguro y reproducible, limita la reutilización open source al spike definido y ejecuta la prueba mínima real. Si Gate 0 pasa, avanza a Gate 1 y entrega math/tests/fixtures ejecutables. Trabaja en archivos, no solo en un plan. Conserva íntegramente la visión V2, nombre oficial pendiente, presupuesto $0 y Devnet. No afirmes compilación o deployment sin evidencia. Actualiza STATUS.md y PLAN_EJECUCION.md al terminar, con el siguiente paso concreto. No publiques ni uses credenciales sin autorización.

En sesiones siguientes:

> Lee AGENTS.md, MASTER_PROMPT_V2_CODEX.md, PLAN_EJECUCION.md y STATUS.md. Revisa git status y la evidencia existente. Continúa desde el primer gate o tarea no bloqueada sin repetir trabajo aprobado. Ejecuta los tests pertinentes, corrige errores y actualiza el estado. Mantén el freeze y deadline.

Para revisión previa a entrega:

> Ejecuta el gate de release del master. Revisa invariantes y permisos, prueba desde un checkout limpio si es posible, confirma hashes/firmas/URLs, identifica fallos críticos y no los ocultes. Prepara el submission packet con estado verificable, atribuciones, video/replay y limitaciones. No envíes la entrega sin autorización.

No pegues el contenido entero del master en cada conversación: consérvalo en el repo, referencia el archivo y continúa con el estado registrado. La documentación oficial de Codex recomienda AGENTS.md para instrucciones persistentes. Las sesiones y los gates no garantizan ejecución autónoma continua; verifica resultados y reanuda según sea necesario.
