# Triage de la revisión `egm-lite` · CAM-116 (T-M1-21, op `pago.cobrar`)

Estado: **aplicado** (2026-12-08). Revisor goldfish (`egm-codebase-details`, contexto limpio) sobre el diff contra 42635e1, sin los informes de `egm-review`. Sin defectos de corrección en el servidor: comprobó el bloqueo antes de `pv_cobrado_neto`, `ya_aplicada` con el mismo `op_id`, `E_DUPLICADO` con el mismo `id` y otro `op_id`, el rechazo de `NaN`/`Infinity`, `E_ESTADO` antes del mensaje de 0011 y los privilegios por defecto de 0014. 8 hallazgos: 7 corregidos y 1 contestado.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 1 | P2 | Las pruebas no fijaban el orden de validación que pide PLAN §4.3 (convertir `id` o `pagado_por` en el `declare` no rompía nada). | Cuatro casos más en `tests/db/op_pago_cobrar.test.mjs`: pedido antes que `id` y `pagado_por` en texto; medio antes que fecha; fecha antes que `pagado_por`. Pasaron a la primera porque la migración ya cumplía; se verificaron en rojo moviendo la conversión de `id` al `declare` (commit de prueba aparte). |
| 2 | P3 | Sobrepago citado como RN-PAG-01; es RN-PAG-02 (SPEC). | Comentario de 0020 y títulos de las pruebas de BD e integración. |
| 3 | P3 | PLAN §3 daba 0020 por pendiente. | «`0001 … 0020` existen». |
| 4 | P3 | Faltaba la versión 1.2 en el historial de PLAN. | Repuesta. |
| 5 | P3 | «(acepta '-infinity' y NaN)» se leía al revés. | «…de 0017, que acepta…» en 0020 y PLAN. |
| 6 | P3 | T-M1-21 estaba en la sección M4 de TASKS. | Movida a M1, tras T-M1-20. |
| 7 | P3 | Comentario de fixtures inexacto. | Corregido: el pedido se crea con la op; estado, cobros previos y stock por SQL. |

## Contestado

| # | Hallazgo | Motivo |
| --- | --- | --- |
| 8 | TASKS sigue `[ ]` aunque PLAN dice «Hecha». | AGENTS.md (pasos 4-5): se marca `[x]` al integrar en la release, como CAM-58 (42635e1). |
