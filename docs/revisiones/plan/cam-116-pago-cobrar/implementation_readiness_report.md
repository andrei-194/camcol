# Etapa 9 · Preparación para implementar · PLAN.md §4.3, `pago.cobrar` (líneas 322-339 y 118)

Revisores: `egm-implementation-readiness`, `egm-codebase-details`, `egm-style` (contexto limpio). Se leyeron además 0001, 0003, 0011, 0013, 0014, 0017, 0018, 0019, `tiposOp.ts`, `writer.ts`, `tiposOpPosteriores.test.ts`, `resumen.ts`, `tests/db`, `tests/integration` y `scripts/test-db.mjs`. Ningún hallazgo de las etapas 5 a 8 se había aplicado.

**Veredicto: no está listo.** Queda listo si se aplican en un mismo pase R1 y R2 de la etapa 8 más los puntos nuevos de abajo.

## Comprobado contra el código

| Afirmación de la etapa 8 | Resultado |
| --- | --- |
| `oc_fecha_hecho` (0018:20-38) sirve tal cual | Sí: solo `AAAA-MM-DD` tras `btrim` (`DATOS_INVALIDOS`), posterior a mañana → `E_FECHA`, medianoche de Bogotá; vacía o en blanco → `now()`. |
| `pv_op_bloquear` (0019:19-27) y `pv_cobrado_neto` (0019:30-35) sirven tal cual | Sí: falta `pedido_id` → `DATOS_INVALIDOS`; uuid ilegible → 22P02 → `DATOS_INVALIDOS`; inexistente o borrado → `E_REF`; fila bloqueada `for update`. |
| 0017 acepta `'-infinity'` | Sí (0017:152-160); también `epoch`, `today`, `yesterday`. |
| `pagos_candado` sale `ERROR_INTERNO` | Sí: `'RN-PAG-01: …'` no cumple `^[A-Z][A-Z0-9_]*(:|$)` (0003:132), P0001 → `ERROR_INTERNO`. |
| PK repetida en `pagos` → `E_DUPLICADO` | Sí, **solo si se llega al `insert`**: con el saldo agotado sale `E_SOBREPAGO`; con el pedido finalizado, `E_ESTADO`. |
| Reintento concurrente con el mismo `op_id` (R4 lo descartó) | **Alcanzable**: `sync_ops` (0001:185-191). B espera el bloqueo; si ya no queda saldo da `E_SOBREPAGO` aunque el cobro entró; si queda, choca en `sync_ops` y responde `ya_aplicada` (sin doble cobro). Mismo límite que PLAN 180. |

## Blocker

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| B1 | readiness, codebase | Copiar 0017 trae tres defectos: (a) fecha (`-infinity`, `epoch`; en blanco → `DATOS_INVALIDOS` en vez de ausente); (b) `'NaN'::numeric` pasa `> 0` y `<> trunc` y termina en `E_SOBREPAGO` (0019 ya lo resolvió: 140, 155, 293, 297; PLAN 208); (c) orden de validación (0017 valida antes de bloquear). Remitir a `oc_fecha_hecho`, `pv_op_bloquear`, `pv_cobrado_neto`; `NaN`/`Infinity` → `DATOS_INVALIDOS`; orden: `pv_op_bloquear` → `id` uuid → `valor`/`medio` → `fecha` → `pagado_por` → estado → sobrepago. Deuda: 0017 acepta `-infinity`. | 327, 333-334 |
| B2 | style | La lista de trabajo cuelga de un solo verbo («crear») para archivos que ya existen; partir en crear / modificar / actualizar, en lista. | 339 |

## Major

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| P1 | readiness, codebase | `cobrado_neto` de la salida = previo + `valor`; `saldo = total − cobrado_neto`. | 329, 337, 339 |
| P2 | readiness | Fila `E_ESTADO`: la op rechaza todo estado distinto de `recibido`/`confirmado`; obligatorio para `finalizado`/`devuelto` (0011 daría `ERROR_INTERNO`). Prueba: esos dos dan `E_ESTADO`. | 336 |
| P3 | codebase | Idempotencia: añadir **Límite conocido** como PLAN 180: ante `E_SOBREPAGO`/`E_ESTADO` en un reintento del mismo `op_id`, la PWA relee el pedido; si el pago con ese `id` existe, es éxito. | 339 |
| P4 | codebase | Prueba «mismo `id`, otro `op_id` → `E_DUPLICADO`» solo con cobro parcial (p. ej. total 40.000, cobro 10.000) y pedido abierto; una sola fila; el mensaje es el crudo de Postgres. | 339 |
| P5 | readiness, codebase, style | `tiposOp.ts`: esquema explícito (`pedido_id` texto, `valor` `z.number().int().positive()`, `medio` enum de 6, `fecha`/`referencia`/`id` opcionales); comentario de cabecera; `resumirOp` con etiqueta literal y `formatCOP` (patrón `gasto.registrar`); prueba en `tiposOpPosteriores.test.ts`. `pago.reembolsar` tampoco está en `TIPOS_OP`: decir dónde se añade. | 339 |
| P6 | codebase, style, readiness | Archivos y casos: concurrencia en `tests/integration/reembolsos.test.mjs` por `aplicar_ops` (patrón de 53-65: un `ok`, un `E_SOBREPAGO`, neto = total); `tests/db/op_pago_cobrar.test.mjs` carga la lista de `op_pedido_venta_posterior.test.mjs` (20-23) más 0020; quitar «triggers una vez» (ya en `reembolsos.test.mjs` 103-133, 326); `ops_extremo_a_extremo`: reemplazar el `POST /pagos` de 94 y dejar el de 165 (rechazo por PostgREST); `entorno.mjs` `pedidoListo` no cambia. | 339 |
| P7 | style | Casos de `tests/db`: uno por cada causa (`E_REF` por pedido y por `pagado_por`; `E_ESTADO` en `finalizado`, `cancelado`, `devuelto`), cobro parcial y segundo que deja `saldo = 0`, `E_SOBREPAGO` sin fila nueva, `ya_aplicada` sin duplicar, cobro tras reembolso usa el neto. | 339 |

## Nit

| # | Hallazgo | Líneas |
| --- | --- | --- |
| Q1 | «Hasta ahora… por SQL en las pruebas» es inexacto: `ops_extremo_a_extremo` (94, 165) inserta por PostgREST y la RLS lo permite; decir vía única por convención (como D-025). | 322 |
| Q2 | `search_path = public, extensions`. | 327 |
| Q3 | Sin fecha se guarda `now()`, no la medianoche. | 334 |
| Q4 | `pagado_por`: si se quita, decir si se ignora o se rechaza (`ops_extremo_a_extremo` 94 lo envía). | 325, 335 |
| Q5 | `E_SOBREPAGO` y `E_PAGO_INMUTABLE` en la lista de códigos. | 135 |
| Q6 | Fila 118 sin D-027; línea 234 vieja (el fixture por SQL de `op_pedido_venta_posterior` sigue válido, solo cambia el texto). | 118, 234 |
| Q7 | Estilo: rutas completas, encabezado «Cliente y pruebas (T-M1-21).», «red de seguridad» → nombrar los triggers. | 339 |
