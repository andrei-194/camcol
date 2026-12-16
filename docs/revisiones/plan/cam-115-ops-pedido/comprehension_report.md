# Etapa 6 · Prueba de comprensión · PLAN.md §4.3, «Operaciones posteriores del pedido de venta» (líneas 174-218)

Revisor: `egm-comprehension`, contexto limpio, leyó **solo** esas líneas (sin SPEC, DECISIONS ni migraciones). Los términos que marca como «no definidos» lo están dentro del bloque; pueden estar definidos en otra parte del repo (D-009, D-025, RN-VEN, 0013, `aplicar_ops`). Para el contrato, lo que cuenta es que **el bloque se entienda solo en lo que decide** (orden de errores, estados, efectos).

### What this proposes

El bloque propone tres operaciones nuevas, que se entregan en la migración `0019_ops_pedido_venta.sql`. Son `pedido_venta.cambiar_estado`, `pedido_venta.editar_items` y `pedido_venta.editar_envio`. Se implementan como funciones SQL `op_pedido_venta_*`. Cada una tiene su fila en `tipos_op`. Las tres exigen conexión y no necesitan `grant`. Cubren todo lo que ocurre con un pedido después de crearlo en estado `recibido`: moverlo de estado, reemplazar su lista de ítems y editar los datos de envío.

Comparten un esquema de ejecución. Primero bloquean la fila del pedido con `for update`. Después validan en un orden fijo: `pedido_id`, existencia, estado, campos y reglas de la transición. Son idempotentes por `op_id`. No reciben totales del cliente, porque los calculan los triggers.

Cada op tiene sus propias reglas:
- `cambiar_estado` valida la transición con `pv_transicion_valida`. Exige motivo para cancelar o devolver. Exige al menos un ítem para confirmar. Al finalizar verifica pago, stock y envío.
- `editar_items` reemplaza la lista completa, fija los precios en el servidor y devuelve advertencias.
- `editar_envio` cambia solo los campos enviados, y según el estado permite todos, solo `transportadora` y `guia`, o ninguno.

### How the existing system works, per this document

Antes de estas ops, `pedido_venta.crear` es la única forma de crear un pedido, y lo deja en `recibido`. La migración 0013 cerró la escritura directa sobre las tablas (regla 4). Todo cambio pasa entonces por una op registrada en `tipos_op`. Las ops se aplican mediante `aplicar_ops`, que da idempotencia por `op_id` y responde `ya_aplicada` en un reintento.

En la base hay triggers de la migración 0001 que calculan subtotal, impuestos, total, reserva (`comprometido`, que sale de los ítems de pedidos `confirmado`) y stock. Otros triggers y funciones aplican reglas: `trg_pv_estado` copia el motivo a `eventos_estado`. `pv_candado` bloquea campos de envío tras finalizar. `pv_totales` rechaza totales por debajo de lo cobrado. `pv_transicion_valida` define las transiciones legales. Los precios salen de `precio_para(artículo, cliente, cantidad)`. Los errores llevan códigos como `E_ESTADO` o `DATOS_INVALIDOS`. Los triggers lanzan mensajes sin código, y por eso las ops validan antes que ellos.

## Hallazgos

Sin Blockers: el revisor pudo parafrasear todas las secciones.

### Major (tocan el comportamiento)

| # | Alcance | Hallazgo |
| --- | --- | --- |
| C1 | línea 178 | «Validan antes que los triggers» no dice qué pasa con los triggers (¿siguen como red de seguridad?) ni qué campo produce cada código (`DATOS_INVALIDOS`, `E_REF`, `E_PRECIO`). El último paso («reglas de la transición») solo aplica a `cambiar_estado`, pero se presenta como común. |
| C2 | línea 193 | `finalizado` junta diez efectos sin orden de evaluación: con varios fallos a la vez no se sabe cuál sale (`E_ENVIO`, `E_PAGO`, `E_STOCK`, `DATOS_INVALIDOS`). «Fija costos» no dice cuáles; «pago incompleto» no está definido (cobrado frente a total). «Descuento > subtotal / total negativo» sale como `DATOS_INVALIDOS`, mientras `editar_items` usa `E_TOTAL` para algo parecido. |
| C3 | línea 194 | «Si hay cobros el estado no cambia por eso» es ambiguo: el revisor lo lee como «el estado sí pasa a `cancelado`/`devuelto` y queda reembolso pendiente», pero el texto no lo asegura, ni dice dónde se guarda el pendiente ni quién lo resuelve. |
| C4 | líneas 192, 180 | «Reserva sin mover stock físico» no define reserva ni stock físico; no dice si `confirmado` puede fallar por falta de stock (el aviso `STOCK` solo se menciona en `editar_items`). |
| C5 | línea 190 | Falta la tabla de transiciones de `pv_transicion_valida`: quien implementa o prueba no sabe desde qué estados se llega a `confirmado` y `finalizado`. Bastan cuatro filas. |
| C6 | línea 204 | Reemplazo de ítems: no dice si el borrado es físico, qué pasa con un `id` repetido en la lista ni si un `id` nuevo generado por el cliente es válido; `item_ids` no dice si trae todos o solo los creados, ni el orden. |
| C7 | línea 205 | `PRECIO_CAMBIO` y `STOCK` no definen cuándo se disparan (¿cualquier diferencia o con tolerancia?, ¿contra el precio calculado o contra el guardado?). «Como en `crear`» remite fuera del bloque. |
| C8 | línea 206 | `descuento_valor`: no dice que es un monto en pesos ni contra qué subtotal se compara (con o sin descuentos por ítem). «Si falta, no cambia» contrasta con `items`, que reemplaza todo. |
| C9 | líneas 214-216 | `editar_envio`: `null` borra `transportadora` y `guia`, pero no se dice qué pasa con `null` en `envio_costo`, `envio_cobrado` y `entrega_tipo`. No se define la diferencia entre `envio_costo` (lo que paga la empresa) y `envio_cobrado` (lo que paga el cliente). «Normalmente 0» no es una regla. |
| C10 | líneas 188, 212, 216 | `entrega_tipo` aparece con lista cerrada en `cambiar_estado` y como `"…"` en `editar_envio`; no se define `propia` frente a `recoge`. |
| C11 | varias | Los códigos (`E_REF`, `E_ESTADO`, `E_PRECIO`, `E_ENVIO`, `E_PAGO`, `E_STOCK`, `E_TOTAL`, `STOCK`, `PRECIO_CAMBIO`) no tienen catálogo en el bloque; `E_REF` cubre tres situaciones distintas (pedido, artículo, ítem ajeno). |
| C12 | línea 174 | Referencias sin resumen en línea (D-009, D-025, 0013, 0014, regla 4, RN-VEN, RN-PAG-06). «Requieren conexión (D-009)» y «no necesitan `grant` (0014)» no explican nada a quien lee aislado. *Revisar: es limitación del método (el revisor no podía abrir otros archivos); lo útil es una frase de contexto, no copiar las decisiones.* |

### Nit

| # | Alcance | Hallazgo |
| --- | --- | --- |
| C13 | línea 177 | `deleted_at is null` implica borrado lógico, pero no se afirma que un pedido borrado responde `E_REF`. |
| C14 | línea 179 | No dice qué devuelve el reintento `ya_aplicada` (¿el resultado original?) ni qué pasa con un `op_id` repetido y datos distintos. |
| C15 | líneas 195, 208, 217 | Las salidas son inconsistentes (`total` sin `subtotal`; `editar_envio` devuelve `total` sin explicar que `envio_cobrado` lo afecta). «`motivo` se ignora en los otros destinos» puede esconder errores del cliente. |
| C16 | línea 174 | El encabezado dice «pendiente» pero el bloque describe en presente, como si ya existiera. |
