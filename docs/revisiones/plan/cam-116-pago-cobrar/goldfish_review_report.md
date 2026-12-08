# Triage de la revisión EGM · PLAN.md §4.3, `pago.cobrar` (CAM-116, T-M1-21)

Estado: **propuesto, pendiente de aprobación del socio** (2026-12-08).

**Objetivo:** `docs/spec/PLAN.md`, líneas 322-339 y fila 118 (más las líneas viejas 53, 124, 135, 234 y 425, SPEC RF-PAG-01 y DECISIONS D-027).
**Origen:** `zoom_out_report.md`, `comprehension_report.md`, `critic_report.md`, `intermediate_zoom_out_report.md` e `implementation_readiness_report.md` (este directorio). Unos 70 hallazgos agrupados en las raíces R1 a R6 de la etapa 8; la etapa 9 los confirmó contra el código y reabrió uno (el reintento concurrente, R4).

## PROPOSE FIX (se aplican al contrato)

| Raíz | Hallazgos | Qué se escribe |
| --- | --- | --- |
| **R1** reutilizar y fijar el orden | E5 M1, N2; E6 C3, C4, C8; E7 K3, K5, K9, T7; E9 B1, Q2, Q3 | La op **no copia 0017**: abre con `pv_op_bloquear(p)` (0019), valida la fecha con `oc_fecha_hecho` (0018) y calcula con `pv_cobrado_neto` (0019). Orden literal: `pv_op_bloquear` (`DATOS_INVALIDOS`/`E_REF`) → `id` uuid si viene → `valor` (numérico, entero, > 0, sin `NaN`/`Infinity`) y `medio` (`DATOS_INVALIDOS`) → `fecha` (`DATOS_INVALIDOS` por formato, `E_FECHA` si es posterior a mañana; sin fecha, `now()`) → `pagado_por` (`E_REF`) → estado (`E_ESTADO`) → `cobrado_neto + valor > total` (`E_SOBREPAGO`). `search_path = public, extensions`. **Deuda** en D-027: 0017 sigue aceptando `'-infinity'` y `NaN` en `pago.reembolsar`; se corrige en otra migración, no en 0020. Sin SQL literal ni lista de columnas más allá de «`pedido_venta_id = pedido_id`, `direccion = 'cobro'`». |
| **R2** qué comprueba la op y qué devuelve | E5 N1, N3; E6 C2, C5, C6, C14; E7 K4, K6, K8; E9 P1, P2 | Fila `E_ESTADO`: la op rechaza todo estado distinto de `recibido`/`confirmado`; para `finalizado`/`devuelto` es obligatorio porque el mensaje de `pagos_candado` (0011) saldría `ERROR_INTERNO`; `pagos_sobrepago` (0017) aplica la misma regla por cualquier ruta. Salida: `cobrado_neto` = previo + `valor`; `saldo = total − cobrado_neto`. Se quita «y los triggers una vez» (ya probados en `reembolsos.test.mjs`); queda la prueba «`finalizado` y `devuelto` dan `E_ESTADO`, no `ERROR_INTERNO`». |
| **R3** «cobrar y finalizar» | E5 M2; E7 B2, K2, K10 | SPEC RF-PAG-01: «una sola **acción** de la pantalla, que envía `pago.cobrar` y luego `pedido_venta.cambiar_estado` (D-027)». PLAN 53: una sola ruta de escritura (`aplicar_ops`) para todo; cobros y estados son ops solo online; «cobrar y finalizar» = dos ops en orden, sin atomicidad (D-027). PLAN 425: los cambios de estado van por §4.3. PLAN 234: `pago.cobrar` llega con T-M1-21; el fixture por SQL de esa prueba no cambia. DECISIONS 33, 180, 224: nota «precisado por D-027». **Límite conocido**: si el cobro entró y la finalización falló, el pedido queda `confirmado` con saldo 0 y la pantalla ofrece «Finalizar» sin volver a cobrar. |
| **R4** cobro duplicado o error falso en un reintento | E5 M3; E6 C1; E7 K1, K2; E9 P3, P4 | Contrato: la pantalla genera `id` (UUID v7) y `op_id` una vez por intento y los reutiliza hasta `ok` o `ya_aplicada` (como D-026). **Límite conocido** (como PLAN 180): un reintento concurrente con el mismo `op_id` puede dar `E_SOBREPAGO` o `E_ESTADO` aunque el cobro entró; la PWA relee el pedido y, si el pago con ese `id` existe, lo trata como éxito. Prueba: total 40.000, cobro de 10.000, mismo `id` con otro `op_id` → `E_DUPLICADO` y una sola fila. |
| **R5** payload y vía única | E5 N4-N6; E7 T1-T3, T5; E9 Q1, Q4 | **`pagado_por` se conserva opcional** con significado «socio que recibió el dinero» (en un cobro en efectivo importa quién lo tiene); `""` = ausente. Se contesta la propuesta de quitarlo: `ops_extremo_a_extremo.test.mjs` 94 ya lo envía y la columna existe (0001:377); quitarlo obligaría a decidir si se ignora o se rechaza. Vía única por convención (la RLS no cambia, como D-025). El comprobante va con `adjunto.vincular` (`entidad: 'pago'`); solo queda fuera `soporte_path`. `resumen.ts` se conserva (consistencia con 0019). `pago.reembolsar` falta en `TIPOS_OP`: se añade en T-M4-08 (CAM-98), anotado en TASKS. |
| **R6** forma y archivos | E5 N7, N8; E7 B1, K7, T4, T6, T8, T9; E9 B2, P5-P7, Q5-Q7 | D-027 gana «Alternativas descartadas»: `pago.registrar` genérica (mezcla reglas de dos direcciones), op atómica `cobrar_y_finalizar` (acopla dos responsabilidades y un `E_STOCK` borraría un cobro real) e INSERT directo (sin idempotencia por `op_id`). La línea 339 se parte en Salida, Fuera de alcance, Límites conocidos y **Cliente y pruebas (T-M1-21)** en lista con crear/modificar/actualizar: crear `0020`, `tests/db/op_pago_cobrar.test.mjs` (migraciones de `op_pedido_venta_posterior.test.mjs` + 0020; casos de E9 P7); modificar `tests/integration/reembolsos.test.mjs` (concurrencia por `aplicar_ops`: un `ok`, un `E_SOBREPAGO`, neto = total), `ops_extremo_a_extremo.test.mjs` (reemplazar el `POST /pagos` de 94; el de 165 se queda), `tiposOp.ts` (esquema de E9 P5 y cabecera), `resumen.ts` («Cobro · {formatCOP(valor)}») y `tiposOpPosteriores.test.ts`; actualizar la fila 0020 a «Hecha», TASKS. Desactualizaciones: fila 118 con D-027, §3 (67), §4.2 (97), §4.3 (124), lista de códigos (135) con `E_SOBREPAGO` y `E_PAGO_INMUTABLE`. Redacción: «la PWA no la encola», «cobro de un pedido de venta», «RN-PAG-01, RN-PAG-02», «Por implementar». |

## DECLINE

| Hallazgos | Motivo |
| --- | --- |
| E6 C7, C9, C10, C11, C12, C13, C15 | Definidos en otras partes de PLAN (0014, glosario, catálogo de códigos, reglas comunes); salen de leer el fragmento aislado. |
| E9 Q7 parcial, T9 de estilo menor | Se aplica solo lo gramatical. |
| E5 «helper compartido para valor y medio» | Deuda ya declarada (D-025); tocaría 0017. |

## CONTEST

| Hallazgo | Evidencia |
| --- | --- |
| E8 R5 «quitar `pagado_por`» | `pagos.pagado_por` existe (0001:377) y ya se envía en cobros (`ops_extremo_a_extremo.test.mjs:94`); en efectivo importa qué socio tiene el dinero. Se redefine en lugar de quitarlo. |
| E8 R4 «descartar el límite del reintento concurrente» | La etapa 9 (codebase) lo mostró alcanzable con `sync_ops` (0001:185-191) y `writer.ts:16,74-82`; se escribe, como PLAN 180. |

## ESCALATE (necesita al socio)

| Punto | Por qué |
| --- | --- |
| RF-PAG-01 y DECISIONS 33 («en un solo paso») | Es decisión de los socios. Para ellos sigue siendo un solo botón; lo único nuevo es que, si la finalización falla (sin stock o sin costo de envío), el cobro queda registrado y el pedido sigue `confirmado` con «Finalizar» disponible. Confirmar que eso es aceptable. |

## Aplicación y re-auditoría (2026-12-08)

- **Socio:** aprobó el triage («dale, sigue») y el punto ESCALATE de RF-PAG-01. Se aplicó todo lo marcado PROPOSE FIX a PLAN §4.3 (y líneas 3, 53, 67, 97, 118, 124, 135, 234, 425), SPEC RF-PAG-01, DECISIONS (33, 180, 224 y D-027) y TASKS (T-M1-21, T-M4-08).
- **Re-auditoría** (`egm-implementation-readiness`, contexto limpio, una sola por el tope): **listo**. Los Blocker B1 y B2 y los Major P1 a P7 quedaron resueltos; quedaron 7 Nit de mecánica. Se aplicaron N1 (concurrencia sin `pedidoListo`), N2 (fixtures por SQL), N3 (`id`/`pagado_por` vacíos y conversión en su paso), N4 (`valor` en texto y `referencia`), N5 (matiz de `E_DUPLICADO`), N6 (`'el cobro'`) y N7 (D-027: «SQL o PostgREST»).
