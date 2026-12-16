# Triage de la revisión `egm-lite` · CAM-114 (T-M4-05b, registrar cobro y finalizar)

Estado: **aplicado** (2026-12-14). Revisor goldfish (`egm-codebase-details`, contexto limpio) sobre `origin/release/h3-operacion...60e95fa`; revisión estática. 8 hallazgos, todos corregidos con la prueba primero.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 1 | P1 | Reintentar «Cobrar y finalizar» tras perder la respuesta del cobro decía «Cobro registrado» y no finalizaba (también con `E_DUPLICADO`). | Confirmado el cobro, se envía la finalización. |
| 2 | P1 | Un pull iniciado antes de finalizar podía devolver el pedido a `confirmado`: `actualizar()` se unía al pull en curso. | `SyncProvider` hace otro pull al terminar el que estaba en curso (vale para toda la app). |
| 3 | P1 | `E_ESTADO` con el pedido ya finalizado salía como error, contra PLAN §4.3. | Se relee el pedido y, si está `finalizado`, es éxito. |
| 4 | P2 | Sin respuesta al finalizar, el mensaje decía «no se finalizó» y «no sabemos». | Solo «El cobro quedó registrado» más la duda. |
| 5 | P2 | `E_PAGO` y `E_ENVIO` no refrescaban y la pantalla podía quedar atascada. | Piden un pull. |
| 6 | P2 | Si el pull cerraba el panel, el error no se veía en ninguna parte. | Sale arriba. |
| 7 | P3 | Sin progreso mientras finalizaba. | El panel sigue con «Guardando…» hasta terminar las dos ops. |
| 8 | P3 | Validación de «sin tipo de entrega» sobrante (`entrega_tipo` no admite nulo). | Eliminada. |
