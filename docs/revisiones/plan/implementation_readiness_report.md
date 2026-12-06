# Etapa 9 · Preparación para implementar · PLAN.md §4.3, «Operaciones posteriores del pedido de venta» (líneas 174-218)

Revisores: `egm-implementation-readiness`, `egm-codebase-details`, `egm-style` (contexto limpio). Se leyeron además 0001, 0003, 0006, 0010, 0011, 0013, 0014, 0015, 0017, 0018, `tiposOp.ts`, `servidorSimulado.ts`, `resumen.ts` y `tests/db`. Ningún hallazgo de las etapas 5 a 8 se había aplicado al documento.

**Veredicto: no está listo para implementar.** Un ingeniero sin contexto tendría que decidir reglas de negocio y dos ingenieros escribirían código contradictorio. Los bloqueos son pocos y casi todos ya estaban en las etapas anteriores; esta etapa los confirma contra el código y añade tres hallazgos nuevos (B-A, M-A, M-B).

## Blocker

| # | Revisor | Hallazgo | Líneas | Cruce |
| --- | --- | --- | --- | --- |
| B1 | readiness, style, codebase | **`pv_candado` no cubre `entrega_tipo`.** El texto dice que lo bloquea; `trg_pv_candado` (0011) compara solo `descuento_valor`, `subtotal`, `impuestos`, `total`, `envio_cobrado` y `envio_costo`. Un UPDATE de `entrega_tipo` en un pedido `finalizado` o `devuelto` pasa sin error. Quien confíe en el trigger lo deja editable. La op debe rechazar con `E_ESTADO` por su cuenta, con una prueba explícita por campo, y el texto debe decir que `pv_candado` solo cubre dinero. Falta decir si reenviar el mismo valor cuenta como cambio (`is distinct from`). | 215 | N4, K19 |
| B2 | readiness | **Faltan la lista de archivos y el plan de pruebas** (estándar de implementation readiness). Hay que fijar archivos a crear y tocar y una matriz mínima: un caso feliz y un caso por cada código de error de cada op. Archivos que el revisor deduce del patrón de 0018: crear `0019_ops_pedido_venta.sql`; crear `tests/db/op_pedido_venta_posterior.test.mjs` (con la lista de migraciones a cargar, que además necesita 0010 para usar `crear` como fixture); crear `tests/integration/op_pedido_venta_posterior.test.mjs` (concurrencia del `for update`); modificar `apps/web/src/infra/sync/tiposOp.ts` (tres entradas con `admiteOffline: false` y esquema Zod, más su comentario de cabecera) y `apps/web/src/ui/pendientes/resumen.ts` (sin `case`, `resumirOp` devuelve el nombre técnico); su prueba en `tiposOpPosteriores.test.ts`; PLAN línea 117 y TASKS. El servidor simulado es genérico y no hay que tocarlo. | bloque | K9, R8 |
| B3 | readiness | **`editar_items`: orden de escritura y `E_TOTAL` intermedio.** `trg_pvi_recalc` recalcula la cabecera fila a fila y `pv_totales` (0017) lanza `E_TOTAL` si el total baja de `cobrado_neto` en cualquier UPDATE intermedio. Un `confirmado` con anticipo que cambia el ítem A por el B falla si se borra antes de insertar. Fijar el orden (insertar, actualizar, borrar) o calcular el estado final antes de escribir, con una prueba en rojo. | 204-206 | M1 |
| B4 | readiness | **Identidad de ítems.** `id` desconocido: ¿ítem nuevo (como en `crear`) o `E_REF`?; `id` repetido en el payload; mismo `articulo_id` en dos líneas (¿escalón de precio por línea o por suma, D-007?); `item_ids` (¿todos o solo los creados?, ¿en qué orden?). Sin esto ninguna aserción es estable. | 204-205 | K3, K4, C6, N3 |
| B5 | readiness | **Reprecio al editar** (reprecio total frente a conservar `precio_lista` y `tasa_impuesto` de las filas que mantienen artículo y cantidad). D-025 no lo registra. La advertencia `PRECIO_CAMBIO` no cuadra con el payload: el ítem de `editar_items` no trae `precio_lista`, así que `campo` es siempre `precio_unitario`; falta decir contra qué se compara (¿el calculado o el guardado?) y el umbral de 0,01 solo aparece en 170. | 205 | M3, N4 |
| B6 | readiness | **Advertencia `STOCK` en `confirmado`** cuenta dos veces el propio pedido (`disponible_para_prometer` ya resta su reserva). Fijar una regla única para `recibido` y `confirmado`. | 207 | M2 |
| B7 | readiness | **Descuento retenido.** Si no viene `descuento_valor` y el subtotal nuevo queda por debajo del guardado, no se valida; el pedido queda atascado al finalizar. El mensaje de `trg_pv_validar` («RF-VEN-03: …») no cumple el regex `^[A-Z][A-Z0-9_]*(:|$)` de `aplicar_ops` y sale como `ERROR_INTERNO`, así que la regla de `finalizado` «descuento > subtotal → `DATOS_INVALIDOS`» es alcanzable (el zoom out la daba por muerta). Decidir: validar siempre el descuento efectivo en `editar_items` y quitar la regla de `finalizado`, o dejarla. Fijar el orden entre `E_TOTAL` y `DATOS_INVALIDOS`. | 193, 206 | M6, N5 |
| B8 | readiness | **`cambiar_estado`: orden de errores y destino inválido.** Falta dónde cae la transición inválida dentro del orden de 178; `estado` fuera de la lista o igual al actual (`DATOS_INVALIDOS` o `E_ESTADO`); y en `finalizado` hay cinco fallos posibles (`E_ENVIO`, `E_PAGO`, `E_STOCK`, `DATOS_INVALIDOS`, `E_TOTAL`) sin orden. El trigger de 0001 evalúa pago y luego stock. Una prueba por par. | 178, 190, 193 | N1, C2 |

## Major

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| M-A | codebase (**nuevo**) | **«La 0013 cerró la escritura directa» sobrestima.** 0013 solo fuerza el nacimiento en `recibido`/`borrador` y cierra consecutivos, costo, borrado de recepciones, archivado de finalizados y motivo de ajustes. La RLS sigue siendo `for all … es_miembro()` y `escritura_directa.test.mjs` (69-100) hace `update pedidos_venta set estado=…` con éxito. La op es la vía única por convención (regla 4), no por bloqueo. Reformular y no prometer una prueba de «escritura directa imposible». | 174 |
| M-B | codebase (**nuevo**) | **Lógica duplicada en vez de reutilizar 0010** («igual que `crear`»): el bucle de 0010 (131-162) cubre `precio_para`, `round(lista·(1−pct/100), 2)`, `E_PRECIO`, `tasa_impuesto`, el aviso `PRECIO_CAMBIO` (umbral 0,01) y la suma de `STOCK`. Decidir en el plan: (a) la 0019 define un helper y redefine `op_pedido_venta_crear` con `create or replace`, con `op_pedido_venta.test.mjs` como guardia; o (b) declarar la duplicación como deuda y prohibir tocar `crear` (0018 ya la reconoce). Aclarar también si el helper redondea `pct` antes de calcular (N5). | 205-207 |
| M-C | readiness, codebase | **`E_PAGO`, `E_STOCK` y `E_ENVIO` solo los puede producir la op** (los triggers no llevan código): hay que fijar qué comprueba y en qué orden. Fórmulas propuestas: `E_PAGO` = `sum(valor)` de `pagos` con `direccion='cobro'` frente a `subtotal − descuento + impuestos + envio_cobrado` con los valores efectivos; `E_STOCK` = por artículo, `sum(movimientos_inventario.cantidad)` frente a la suma de `items.cantidad` (stock físico, no `disponible_para_prometer`); `E_ENVIO` = `transportadora` con `envio_costo ≤ 0`. Orden de triggers: `pv_a_validar` → `pv_candado` → `pv_estado` → `pv_totales`. El chequeo de stock de la op corre sin el bloqueo por artículo del trigger; una carrera sale como `ERROR_INTERNO`. `E_STOCK` está en la lista de 134, `E_ENVIO` y `E_TOTAL` no: añadirlos al catálogo. Decidir: triggers como red de seguridad y la op solo mejora el código. | 190-193 |
| M-D | readiness | `editar_envio`: `null` (y clave ausente frente a `null`, vía `p ? 'clave'`), cadena vacía (`crear` normaliza `''` a `null`), payload sin campos editables (¿éxito sin cambios o `DATOS_INVALIDOS`?), `envio_*` numéricos o enteros COP. `E_TOTAL` si sube `envio_cobrado`. | 214-217 |
| M-E | readiness | `cambiar_estado`: `entrega_tipo` y `envio_costo` se aceptan en todo destino y solo se usan en `finalizado`; duplican `editar_envio` (el zoom out recomienda quitarlos). «Si no, valen los del pedido» → «si no vienen, se usan los del pedido»; ¿`E_ENVIO` se evalúa sobre el recibido o el guardado? | 187-193 |
| M-F | readiness | **`cancelado`/`devuelto` con cobros:** el estado **sí** cambia y queda el reembolso pendiente (RN-VEN-02); el texto «no cambia por eso» se lee al revés. Falta una prueba de que `motivo` en destinos sin motivo no se escribe en `motivo_estado`, y la longitud máxima del motivo. «Pago incompleto» sin definir (`cobrado_neto < total`). | 191-194 |
| M-G | readiness | **Idempotencia:** el reintento concurrente de `cambiar_estado` espera el `for update` y luego da `E_ESTADO`, no `ya_aplicada`. Solo se prueba con dos conexiones (`tests/integration`). Decidir: aceptar con una nota (la PWA lo trata como éxito si el pedido ya está en el estado pedido). Decir qué devuelve `ya_aplicada`. | 179 |
| M-H | readiness | `pedido_id` no uuid: el cast lanza `22P02`, que `aplicar_ops` mapea a `DATOS_INVALIDOS`; una llamada directa a la función vería otro SQLSTATE. Un pedido con `deleted_at` debe dar `E_REF` (no está dicho). | 178 |
| M-I | codebase | **La op de cobro no existe.** `T-M4-05b` exige el cobro, pero no hay `pago.cobrar` en `tipos_op` ni en `TIPOS_OP`. Las pruebas de `finalizado` deben insertar cobros por SQL hasta T-M4-06. Anotarlo en el plan de pruebas. | 193-194 |
| M-J | style | Falta marcar obligatorios y opcionales en los JSON (los vecinos usan `?`); «subtotal» en 206 sin decir que es el de los ítems resultantes; `PRECIO_CAMBIO`/`STOCK` sin forma del objeto en este bloque. | 184-202, 206 |

## Nit

| # | Hallazgo |
| --- | --- |
| N-1 | `entrega_tipo: "…"` debe enumerar `transportadora \| propia \| recoge` (212). |
| N-2 | `RN-VEN-03` con tres sentidos (203, 215, 357); el candado viene de 0011 (RN-COS-02, RN-PAG-01). |
| N-3 | Salidas: ¿`total` es el posterior a la transición?; `editar_envio` devuelve `total` sin `subtotal`; ¿`transportadora` y `guia` pueden salir `null`? |
| N-4 | Encabezado «pendiente» con cuerpo en presente: «a implementar». Línea 174 mal redactada («`pedido_venta.crear` nace el pedido»). |
| N-5 | Borrado de ítems: ¿físico o `deleted_at`? Efecto en `sync_pull`. |
| N-6 | «No manda `subtotal`, `impuestos` ni `total`» (180) frente a «si los envía se ignoran» (168); citar 0011 y 0017 además de 0001. |
| N-7 | «Regla 4» (174) sin documento; «costo de la finalización» (194) = `costo_unitario` fijado en los ítems; `trg_pv_estado` deja `motivo_estado` en nulo (como en 279). |
| N-8 | «Abren con `select …`» (177): sujeto poco claro y no aplica a `editar_envio`, que no lee ítems ni pagos. |
| N-9 | `pedidos_venta.op_id` queda nulo, como en 0008-0010: decirlo. |
| N-10 | Unificar ejemplos de JSON con la convención de 306-309. |

## Qué de las etapas anteriores bloquea escribir pruebas

| Bloquea las pruebas | Solo calidad del documento |
| --- | --- |
| M1 (orden de escritura), M2 (STOCK), M3 (reprecio), M6 (descuento), C6/K3/K4 (ids y artículo repetido), C2/N1 (orden de errores y destino inválido), N4/K19 (`entrega_tipo` y candado), C9 (`null`), K9 (archivos y pruebas), K1 (concurrencia) | C1, C12, C16, K13-K18, K22-K25, N6-N9 |

## Lo que sí está bien definido

- `pv_transicion_valida` tiene exactamente las 5 transiciones; no existe `recibido→finalizado`, `finalizado→cancelado` ni repetir estado.
- `trg_pv_estado` repone stock con el `costo_unitario` de los ítems (el de la finalización), copia el motivo a `eventos_estado` y lo deja en nulo.
- `v_stock.comprometido`, `v_por_reembolsar`, `pv_totales` con `E_TOTAL` y el patrón `select … for update … deleted_at is null` coinciden con el código.
- Que la op valide antes que los triggers es correcto y necesario: sus mensajes no tienen código válido y caen en `ERROR_INTERNO`.
- El registro en `tipos_op`, `search_path = public, extensions` y los default privileges de 0014 coinciden con 0010 y 0018.
