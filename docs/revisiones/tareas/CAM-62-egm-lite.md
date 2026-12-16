# Revisión EGM-lite · CAM-62 · Lista y detalle de compras (T-M5-02)

Rama `CAM-62-detalle-orden-compra`, base `release/h3-operacion` (`4d38be1`). Revisor goldfish con contexto limpio sobre el diff `release/h3-operacion...HEAD` (sin `docs/revisiones`). Sin cambios de spec ni de plan, por eso no hubo `egm-review`.

Resultado: 1 P1, 4 P2, varios P3. Verificado sin defecto: doble envío, aritmética en milésimas y centavos, hooks antes de los `return`, cancelar solo con conexión, contratos Zod frente a 0018.

## Arreglados (prueba en rojo primero)

- [P1] Una compra registrada sin señal y aún sin subir ofrecía recibir, pagar y cancelar, y el servidor respondía `E_REF`. Ahora `ordenSinSubir` (fila `_pendiente` o su `orden_compra.registrar` en la outbox) oculta las tres acciones y pide subirla primero.
- [P2] El `put` de la fila local usaba la copia del render y callaba el error: ahora una transacción relee la fila actual y le suma el cambio; si falla, lo dice y pide «Actualizar».
- [P2] Una línea que se agotaba con el panel abierto daba un error invisible: `validarRecepcion` y `armarRecepcion` la ignoran.
- [P2] Los errores del servidor salían arriba, lejos del botón: ahora salen dentro del formulario.
- [P3] Nombre de una prueba; «Proveedor sin nombre» mientras cargan o fallan los terceros; fecha de D-019; aviso con catálogo en error; prueba del 401 con aviso.

## Contestados

- [P2] Hueco entre subir la op y el pull siguiente: depende de que falle el pull que lanza Pendientes; el servidor frena todo exceso. Anotado como límite en D-019.
- [P3] `TASKS.md` con `[x]` antes de integrar: patrón de la release; el issue sigue en *In Progress* hasta integrar.
- [P3] Ramas sin prueba (`revision` y el `.catch`): `recibir`, `pagar` y `cancelar` no producen `revision`; el `.catch` se reemplazó por un mensaje con su prueba.

Pruebas: `npm test` 701, tipos, lint y build en verde. Sin Blocker ni Major abiertos. Pendiente de verificar en el teléfono a 360 px: recibir con y sin señal, pagar y cancelar con «Requiere conexión».
