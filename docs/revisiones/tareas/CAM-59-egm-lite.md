# Triage de la revisión `egm-lite` · CAM-59 (T-M4-06, cobro en el detalle del pedido)

Estado: **aplicado** (2026-12-14). Revisor goldfish (`egm-codebase-details`, contexto limpio) sobre `76e1be5..7d31828`; revisión estática. 6 hallazgos: 5 corregidos con TDD y 1 pasado a otra tarea.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 2 | P0 | Respuesta perdida y panel reabierto: se cobraba dos veces. | El intento sin confirmar se guarda por pedido fuera de la pantalla; aviso de que no se sabe si quedó y pull. |
| 3 | P1 | Cambiar un campo al reintentar mostraba el error `E_DUPLICADO` en inglés, sin refrescar. | Mensaje en español, se cierra el panel y se pide el pull. |
| 4 | P1 | No se cumplía la regla de PLAN §4.3: si el pago con ese `id` existe, es éxito. | Se busca antes de validar, al reabrir y tras `E_SOBREPAGO`/`E_ESTADO` con pull. |
| 5 | P1 | `pedidoTrasCobro` podía duplicar el pago que el pull ya había traído. | Filtra el mismo `id` antes de agregar. |
| 6 | P3 | Regla de sobrepago y lista de medios duplicadas. | Usa `validarCobro` del dominio y deriva `MEDIOS` de `MEDIOS_COBRO`. |

## Pasado a otra tarea

| # | Sev. | Hallazgo | Justificación |
| --- | --- | --- | --- |
| 1 | P0 | Un total con centavos no se puede pagar completo ni finalizar. | La causa está en el servidor (0001) y es anterior al diff. Redondeo al peso aprobado por el socio; T-M1-22 (CAM-117), antes de T-M4-05b. Ver D-028. |
