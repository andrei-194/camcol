# Triage de la revisión `egm-lite` · CAM-58 (T-M4-05a, detalle del pedido)

Estado: **aplicado** (2026-12-07). 11 hallazgos del revisor goldfish: 8 corregidos con TDD (rojo en un commit aparte), 3 contestados. Ninguno bloqueante.

## Corregidos

| # | Sev. | Hallazgo | Arreglo |
| --- | --- | --- | --- |
| 1 | P2 | Cada reintento usaba un `op_id` nuevo: si la respuesta se perdía, el reintento daba un `E_ESTADO` falso sobre una acción propia. | `PedidoDetalle` guarda el `opId` por intento (firma tipo+datos) y lo reutiliza hasta que se aplica. |
| 2 | P2 | `E_ESTADO`/`E_REF` decían «actualiza» sin refrescar nada; el texto «Pulsa Actualizar» apuntaba a un botón inexistente. | Ante esos códigos se llama a `refrescar()` y se recarga el historial; el texto dice «Actualizar datos» en Ajustes. |
| 3 | P2 | El diff del panel de envío se armaba contra la vista viva: un pull con el panel abierto borraba la guía del otro socio. | El panel congela el pedido base al abrirse y arma el diff contra él. |
| 4 | P2 | `DATOS_INVALIDOS` salía crudo con prefijo de código. | `mensajeErrorOp` quita el prefijo `CODIGO:` y explica el caso descuento > subtotal. |
| 5 | P2 | «Agregar artículo» ofrecía inactivos; artículos sin nombre se llamaban todos «Artículo». | Filtro `activo !== false`; nombre de respaldo con el inicio del id. |
| 6 | P3 | El error de un botón directo caía dentro del panel abierto. | El mensaje guarda su `origen`; solo se muestra en el panel que lo envió. Editar ítems y cancelar se deshabilitan mientras se envía. |
| 7 | P3 | Ramas sin prueba. | Pruebas de red caída, devolución rechazada, «Completar guía» (solo `guia`, RN-VEN-03) y descuento de ítem. |
| 8 | P3 | Transportadora guardada con espacios daba un «hay cambios» falso; `pesos` duplicado; comentario de `ItemVista` desalineado. | Se recorta lo guardado, `pesos` se exporta de `pedido.ts` y el comentario dice «a centavos». |

## Contestados (sin cambio)

- **`motivo_estado: null` tras cambiar estado:** coincide con el servidor, que lo deja en nulo tras copiarlo a `eventos_estado`.
- **Ítems sin precio hasta el pull:** transitorio y deliberado (D-026); se llama a `refrescar()` y «—» es más honesto que inventar un precio.
- **`E_STOCK`/`E_PAGO`/`E_ENVIO` sin uso aquí:** tres líneas que T-M4-05b necesita enseguida; evitan volver a tocar `mensajeErrorOp`.
