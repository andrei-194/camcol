# Etapa 8 · Zoom out intermedio · PLAN.md §4.3, «Operaciones posteriores del pedido de venta» (líneas 174-218)

Revisor: `egm-zoom-out`, con los informes de las etapas 5, 6 y 7 como contexto (ninguno aplicado todavía al documento). Sin Blockers.

**Veredicto.** La forma del bloque es correcta y no hay que rehacerla: tres ops de una responsabilidad cada una, sin `cambiar_pedido` genérico, con `precio_para` y los triggers de 0001, solo con conexión (D-009). Los cerca de 47 hallazgos de las etapas 5 a 7 se reducen a **9 problemas de raíz**. Aplicados, el bloque queda más corto que hoy.

## Problemas de raíz

| Raíz | Sev. | Hallazgos fusionados | Decisión recomendada |
| --- | --- | --- | --- |
| **R1** La op repite las validaciones de los triggers (`E_PAGO`, `E_STOCK`, `E_ENVIO`, descuento/total) | Major, obligatorio | M5, N5, C2, N1, K12, K21 (parte), N10 (parte) | Los triggers son la red de seguridad; la op solo comprueba antes para dar un código estable (una frase). **No** reemplazar triggers en 0019. Cortar la regla muerta «descuento > subtotal o total negativo» en `finalizado`. Fijar `E_PAGO` antes de `E_STOCK`. Destino fuera de la lista: `DATOS_INVALIDOS`. Una prueba que fuerce cada trigger y confirme el código que sale (cubre el regex de `aplicar_ops`). Cada regla en un solo lugar, la otra remite. |
| **R2** `cambiar_estado → finalizado` y `editar_envio` escriben lo mismo | Major, obligatorio | M4, K19 (parte), C10 (parte) | Quitar `entrega_tipo` y `envio_costo` del payload de `cambiar_estado`; la pantalla llama `editar_envio` y luego `cambiar_estado`. Conservar `E_ENVIO` como comprobación de `finalizado` (transportadora con costo 0) y documentarlo en el catálogo de códigos. |
| **R3** La semántica de «reemplazar» en `editar_items` está sin cerrar | Major, obligatorio | M1, M2, M3, M6, K3, K4, K8, N3, C6, C7, C8, N9 | Seis reglas, anotadas en D-025: (1) `E_TOTAL` y descuento se evalúan sobre el **resultado final**; el orden de escritura es detalle de implementación, con una prueba en rojo (anticipo y cambio de ítem A por B). (2) Aviso `STOCK`: una sola regla en ambos estados, `v_stock.faltante > 0` para los artículos tocados. (3) Reprecio: conservar `precio_lista` y `tasa_impuesto` de las filas con `id` que mantienen artículo y cantidad; recalcular solo las nuevas o las que cambian (o dejar escrita la decisión de reprecio total). (4) Artículo repetido en `items`: `DATOS_INVALIDOS`. (5) `id` repetido: `DATOS_INVALIDOS`; `id` desconocido se acepta como ítem nuevo (igual que `crear`); `E_REF` solo para un `id` de otro pedido. (6) Descuento efectivo (enviado o guardado) contra el subtotal **nuevo**. Se mantiene el reemplazo porque la UI necesita ids estables (T-M2-03). |
| **R4** `cancelado`/`devuelto` con cobros y `confirmado` ambiguos | Major | C3, K16, C4, C5, N10 (`motivo`) | «El pedido cambia de estado igual y queda con reembolso pendiente (`v_por_reembolsar`)», separando `cancelado` de `devuelto`. Tabla de `pv_transicion_valida` en cuatro filas. Confirmar no falla por stock (el aviso lo da la pantalla). `motivo` solo donde corresponde; la op no lo escribe en otros destinos. |
| **R5** `editar_envio`: huecos de contrato | Major | N2, N4, C9, C10, K18, K19 (parte), K23 | `null` solo borra `transportadora` y `guia`; en las demás columnas es `DATOS_INVALIDOS`. Clave ausente frente a `null` se distingue por presencia. `E_TOTAL` si subir `envio_cobrado` deja el total bajo `cobrado_neto`. `E_ESTADO` para **todos** los campos bloqueados en `finalizado` y para `cancelado`/`devuelto`; el bloqueo de `entrega_tipo` es regla de la op. «No se limpian solas» para `transportadora` y `guia` viejas. Cortar «normalmente 0». Enumerar `entrega_tipo` en el JSON. |
| **R6** Texto repetido y citas contradictorias | Major (redacción) | N6, N7, N8, C1, C12, C13-C16, K11, K13-K15, K17, K22, K24, K25 | Una pasada sin decisiones nuevas: cortar 177-178 a «mismas reglas comunes que 0018, con `pedidos_venta`»; último paso del orden = «reglas propias de la op»; una cita por regla (`RN-VEN-03`, `RF-VEN-05`); quitar fórmulas copiadas de 169; partir 180; reescribir la apertura; sublistas en 193 y 215; remitir a D-025 las decisiones «a revisar». Una frase de contexto al inicio (C12), sin copiar decisiones. |
| **R7** Idempotencia con duplicados concurrentes | Major, **fuera de este bloque** | K1, C14 | Es propiedad de `aplicar_ops` y de todas las ops. **No arreglarlo en 0019** (obligaría a pasar `op_id` a los handlers y a un `advisory_lock`). Dejar escrito el límite conocido: la PWA trata `E_ESTADO` como éxito si el pedido ya está en el estado pedido, o tarea aparte. Aclarar en una línea qué devuelve `ya_aplicada`. |
| **R8** Subsecciones «Cliente» y «Pruebas»; alternativas | Nit | K9, K10 | Una línea que remita a T-M1-20 y a la tarea de UI (`TIPOS_OP`, `admiteOffline: false`, `resumirOp`, pruebas). Alternativas descartadas (una sola `actualizar`, ops granulares) en una o dos líneas de D-025. |
| **R9** Seguridad y auditoría menor | Nit | K21, K20, K19 (resto) | `EXECUTE` abierto a `authenticated` es el mismo patrón que 0010: declararlo aceptado, no revocar nada. |

## Fuera de alcance (declarar y no construir)

| Tema | Decisión |
| --- | --- |
| Concurrencia optimista (`updated_at_esperado`, `E_CONFLICTO`) (K2) | No. Son dos socios y `for update` ya serializa. Declarar en D-025 «sin control de versión; gana la última» y revisar si ocurre. |
| Ops para dirección, municipio, fecha estimada, notas o cliente (K6) | No ahora; no-objetivo en una línea. Si la UI de editar pedido las exige, será otra op posterior, no ampliar `editar_envio`. Hoy nadie puede editarlas tras `crear`. |
| Auditoría o motivo en ediciones (K20) | No; `updated_at` basta, sin requisito en SPEC. |
| `advertencias` y saldo en la salida de `cambiar_estado` (K7) | No; la pantalla lee `v_stock` y `v_por_reembolsar`. Salida `{pedido_id, estado, total}`. |
| Reemplazo de triggers en 0019 (M5, opción) | No. |
| Pedido pagado sin vía de bajar el total (K5) | No construir nada; límite en una línea: «un pedido pagado no baja de total; el reembolso solo entra en `cancelado`/`devuelto` (RN-PAG-03)»; la pantalla muestra `E_TOTAL`. |

## Obligatorio antes de escribir las pruebas en rojo

1. R3: los seis puntos resueltos y anotados en D-025.
2. R2: quitar los campos de envío de `cambiar_estado` y aclarar `E_ENVIO`.
3. R1: declarar el trigger como red de seguridad, fijar el orden de errores y cortar la regla muerta.
4. R4: tabla de transiciones, redacción de `cancelado`/`devuelto`, `motivo` solo donde corresponde.
5. R5: semántica de `null`, códigos de campos bloqueados y `E_TOTAL`.

R6 a R9 pueden hacerse en la pasada de redacción o diferirse sin bloquear las pruebas.
