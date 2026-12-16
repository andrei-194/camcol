# Triage de la revisión `egm-lite` · CAM-66 (T-M6-01, pantalla de stock)

Estado: **aplicado** (2026-12-16). Revisor goldfish (`egm-codebase-details`, contexto limpio) sobre `00ba036..4609b7d`; revisión estática. Sin P0 ni P1; 4 hallazgos: 3 corregidos y 1 rebatido.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 1 | P2 | Ya sincronizado y sin artículos, el estado vacío prometía «la primera sincronización». | Mensaje distinto según haya habido pull. |
| 2 | P2 | El orden por nombre, los inactivos con comprometido o en camino y el error de lectura no tenían prueba. | Pruebas añadidas. |
| 3 | P3 | «Datos al …» salía dos veces (barra del marco y pantalla). | Queda solo la barra (RF-INV-05), probada desde la ruta. |

## Rebatido

| # | Sev. | Hallazgo | Justificación |
| --- | --- | --- | --- |
| 4 | P3 | La prueba cita `[E15]`, que en SPEC describe el dashboard. | `TASKS.md` asigna E15 a T-M6-01; el dashboard lo cubre CAM-73, que también lo cita. |
