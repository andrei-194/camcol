# egm-lite · CAM-115 (T-M1-20) · ops del pedido de venta

Diff revisado: `origin/release/h3-operacion...CAM-115-ops-pedido-venta` (migración 0019, `tiposOp.ts`, `resumen.ts` y pruebas db, integración y web). Revisor goldfish con contexto limpio. Sin carreras ni interbloqueos nuevos; códigos y salidas coinciden con PLAN §4.3.

| # | Sev. | Hallazgo | Resolución |
| --- | --- | --- | --- |
| 1 | P1 | `editar_items` daba `E_TOTAL` falso al actualizar ítems con `id` que cambian en sentidos opuestos con cobro parcial (cada `update` recalculaba el total en un paso intermedio). | Corregido: una sola sentencia `UPDATE … FROM unnest`. Prueba en rojo primero. PLAN §4.3 ajustado. |
| 2 | P2 | La cadena `"NaN"` pasaba las validaciones numéricas y se guardaba (total NaN, `E_TOTAL` evadido). | Corregido: `DATOS_INVALIDOS` en `cantidad`, `descuento_pct`, `descuento_valor`, `envio_costo` y `envio_cobrado`. |
| 3 | P3 | La op calculaba con valores que la columna redondea al guardar (`cantidad` a 3 decimales, `descuento_pct` a 2). | Corregido: se redondea antes de calcular. |

CONTEST: ninguno. Pruebas: `tests/db/op_pedido_venta_posterior.test.mjs` (43 casos, 3 nuevos con el prefijo `[egm-lite Pn]`).
