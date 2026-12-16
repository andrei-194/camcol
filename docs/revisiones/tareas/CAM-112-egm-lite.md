# Revisión EGM-lite · CAM-112 · Ops posteriores de la orden de compra (T-M1-19)

Rama `CAM-112-ops-orden-compra`, base `release/h3-operacion` (`ff1cb0b`). Revisor goldfish con contexto limpio sobre el diff `release/h3-operacion...HEAD` (sin `docs/revisiones`). El diseño ya había pasado dos rondas de `egm-review` (`docs/revisiones/spec/CAM-112-*`), por eso no se repitió.

Resultado: 0 P0/P1, 1 P2, 4 P3. Verificado sin defecto: bloqueo `for update` y orden de bloqueo, lecturas tras el bloqueo, idempotencia y atomicidad, funciones INVOKER con `search_path` fijo, sin escritura directa de stock, `EXECUTE` cubierto por 0014, `NaN`/`Infinity` en cantidad o valor, y coincidencia con PLAN §4.3.

## Arreglados

- [P3] `oc_fecha_hecho` aceptaba `-infinity`, `epoch`, `yesterday`: ahora exige `AAAA-MM-DD` (`DATOS_INVALIDOS`). Prueba en rojo primero (`fecha infinita o palabra clave`).
- [P3] Orden de validación `E_ESTADO` antes que los campos: prueba para recibir una orden cancelada con recepción inválida y cancelar una recibida con motivo vacío.
- [P3] La prueba de integración «cancelar y pagar simultáneos» ya no promete exclusión: su nombre dice lo que comprueba (pagar y luego cancelar es válido).
- [P2] Pagos de una orden cancelada sin informe ni devolución: ticket [CAM-113](https://linear.app/caminocol/issue/CAM-113), citado en D-018. T-M5-02 avisa en la UI al cancelar una orden con pagos. No se cambió `resumen_periodo` (regla de negocio por decidir).

## Contestados

- [P3] Sobrepago sin redondear a 2 decimales (hasta un centavo con entradas que la UI no produce). PLAN §4.3 lo declara; anotado en D-018 como deuda aceptada.
- [P3] `TASKS.md` marca `[x]` antes de integrar: es el patrón de esta release; el issue sigue en *In Progress* hasta integrar.

Pruebas: `npm run test:db` 21 suites, 0 fallas; `npm run test:integration` 6 suites, 0 fallas. Sin Blocker ni Major abiertos.
