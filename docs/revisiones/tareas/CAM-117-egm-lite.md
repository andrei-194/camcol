# Triage de la revisión `egm-lite` · CAM-117 (T-M1-22, total del pedido al peso)

Estado: **aplicado** (2026-12-14). Revisor goldfish (`egm-codebase-details`, contexto limpio) sobre `origin/release/h3-operacion...ea6a332`; revisión estática. Sin P0 ni P1; 3 hallazgos.

Verificado sin hallazgos: `trg_pv_estado` y las dos ops de edición en `0021` son copia de 0001/0019 salvo el uso de `pv_total` (y el `search_path` que puso 0004); ninguna migración posterior les cambió algo que la copia pierda.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 1 | P2 | `TASKS.md`: la línea de T-M1-22 cita D-028 en lugar de D-029 para el redondeo. | Corregir la cita. Casilla `[x]` y nota «Hecha» puestas al integrar. |
| 2 | P3 | La excepción para `devuelto` no tiene prueba: el caso actual llega desde `finalizado`. | Actualizar `notas` del pedido ya devuelto y comprobar que conserva 14.249,05. |
| 3 | P3 | El encabezado de `totales.ts` aún remite a `trg_pv_totales` (0001). | Remitir a 0021. |
