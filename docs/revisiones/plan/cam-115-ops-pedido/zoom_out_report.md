# Etapa 5 · Zoom out e inventive catalyst · PLAN.md §4.3, «Operaciones posteriores del pedido de venta» (líneas 174-218)

Tarea: T-M1-20 (CAM-115), D-025. Revisores: `egm-zoom-out` y `egm-inventive-catalyst` (contexto limpio). Sin Blockers.

## Hallazgos Major

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| M1 | catalyst | `editar_items` por reemplazo puede fallar con `E_TOTAL` en un paso intermedio aunque el resultado final sea válido. `pvi_recalc` recalcula la cabecera en cada fila y 0017 compara el total con el cobrado neto en cada UPDATE. Caso normal: `confirmado` con anticipo, cambiar el ítem A por el B. El contrato no fija el orden de escritura. Propuesta: la op calcula el estado final en memoria, valida `E_TOTAL` y descuento con error propio, y escribe en orden insertar, actualizar, borrar; más una prueba en rojo con cobro parcial. | 204-206 |
| M2 | ambos | La advertencia `STOCK` de `editar_items` cuenta dos veces el propio pedido cuando está `confirmado` (`disponible_para_prometer` ya resta su reserva). «Como en `crear`» es ambiguo. Opciones: sumar de vuelta la cantidad actual del pedido, o avisar solo si `v_stock.faltante > 0` para los artículos tocados (una sola regla en ambos estados). | 207 |
| M3 | catalyst | Reprecio silencioso de todos los ítems al editar: un pedido `confirmado` que el cliente ya aceptó cambia de precio si la lista cambió. Propuesta: conservar `precio_lista` y `tasa_impuesto` de las filas con `id` que mantienen artículo y cantidad; recalcular solo las nuevas o las que cambian. Si se prefiere reprecio total, que sea decisión explícita en D-025. | 205 |
| M4 | zoom-out | `cambiar_estado → finalizado` duplica a `editar_envio` (`entrega_tipo`, `envio_costo`, `E_ENVIO`): dos caminos que escriben lo mismo. Con KISS, quitar esos campos de `cambiar_estado`; la pantalla llama `editar_envio` y luego `cambiar_estado`. Si se dejan, anotar la razón en D-025 y documentar `E_ENVIO` en SPEC. (El catalyst lo reporta como Nit 6.) | 187-188, 193, 212-215 |
| M5 | zoom-out | Validaciones duplicadas en `finalizado` (`E_PAGO`, `E_STOCK`, `E_ENVIO`, descuento/total) frente a `trg_pv_estado` y `trg_pv_validar`: pueden divergir, el stock se mira sin el bloqueo por artículo y una carrera sale como `ERROR_INTERNO`. Opción estructural: la 0019 reemplaza esos triggers para anteponer el código al mensaje y la op solo deja pasar la excepción. Si no, declarar que el trigger es la red de seguridad. | 193 |
| M6 | zoom-out | `editar_items`: el descuento puede quedar mayor que el subtotal si no se manda `descuento_valor` y los ítems nuevos bajan el subtotal. Validar siempre el descuento efectivo (enviado o guardado) contra el subtotal nuevo. (El catalyst lo reporta como Nit 9.) | 206 |

## Nit

| # | Hallazgo | Líneas |
| --- | --- | --- |
| N1 | `cambiar_estado`: un destino fuera de la lista (`recibido`, vacío, basura) debe ser `DATOS_INVALIDOS`; `E_ESTADO` queda para transición no permitida o repetida. Fijar el orden `E_PAGO` antes de `E_STOCK`, como el trigger. | 178, 190 |
| N2 | `editar_envio`: subir `envio_cobrado` puede violar `E_TOTAL` (0017); hoy solo lo cita `editar_items`. | 212-216 |
| N3 | `editar_items`: un ítem sin `id` con `articulo_id` repetido, ¿se suma o se rechaza? | 204 |
| N4 | `pv_candado` (0011) no bloquea `entrega_tipo`; el bloqueo es regla de la op (`E_ESTADO`) para no salir de `transportadora` con `envio_costo` en 0 (0015, H-07). La op debe devolver `E_ESTADO` para todos los campos bloqueados, no solo `entrega_tipo`. | 215 |
| N5 | Regla muerta en `finalizado`: «descuento mayor que el subtotal o total negativo» no se alcanza (`crear` y `editar_items` lo impiden, `E_TOTAL` cubre el resto). Quitar la frase y, si existe, su prueba. | 193 |
| N6 | Nivel de detalle: líneas 177-178 repiten la plantilla de la 0018 (bastaba «mismas reglas comunes que 0018, con `pedidos_venta`»); «Reserva sin mover stock físico» (192), «si hay cobros el estado no cambia por eso» (194) y «con `propia`/`recoge` el costo es 0» (216) no imponen nada. | 177-178, 192, 194, 216 |
| N7 | Citas cruzadas: RN-VEN-03 en SPEC solo trata `finalizado_en`; el candado viene de 0011/RN-COS-02 y la edición de ítems del guard `trg_pvi_guard` de 0001. | 203, 215 |
| N8 | D-025 marca (a), (b), (c) como «a revisar» y PLAN las expone como definitivas; remitir a D-025 o marcarlas. El reprecio de ítems (M3) tampoco figura en D-025. | 174-218 |
| N9 | «Reemplaza» con tres casos (borrar, actualizar, crear) es más complejo que borrar todo y reinsertar; se justifica solo si los ids estables de los ítems importan a la UI (UUID v7, T-M2-03). | 204 |
| N10 | Pago al finalizar: el trigger suma solo `direccion = 'cobro'`; en `recibido`/`confirmado` no hay reembolsos (RN-PAG-03), así que RN-VEN-05 coincide. Decirlo en el contrato. `motivo` se ignora en destinos sin motivo: la op no debe escribirlo en `motivo_estado`. | 193 |

## Lo que no necesita cambio

- Tres ops de una responsabilidad cada una; sin `cambiar_pedido` genérico, sin tablas ni capas nuevas.
- Reutiliza `precio_para` y los triggers de 0001 para totales, reserva y stock; solo online, coherente con D-009 y 0018.
- `editar_envio` en `finalizado` solo con `transportadora` y `guia` coincide con `pv_candado` y RF-VEN-05.

## Nota

Ningún revisor leyó 0010, 0013 ni 0018 en detalle. Esto no cambia los hallazgos.
