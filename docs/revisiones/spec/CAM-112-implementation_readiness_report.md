# CAM-112 · Etapa 9: preparación para implementar

Revisor: `egm-implementation-readiness`. Veredicto: **no**. Con el texto actual, quien escriba la migración tendría que adivinar en al menos 6 puntos. Revisó `PLAN.md:194-222` contra 0001, 0003, 0005, 0008, 0012, 0013, 0014, 0017, `tiposOp.ts` y `op_compra.test.mjs`.

## 🔴 Blockers

1. **El motivo no «queda en `motivo_estado`»** (PLAN 219). `trg_oc_estado` (0001:582-584) lo copia a `eventos_estado.motivo` y pone `motivo_estado := null`. La prueba debe verificar `eventos_estado` (entidad `orden_compra`, estado `cancelada`, motivo). Definir `btrim` y qué pasa con un motivo solo de espacios o no textual.
2. **«Ya recibido» y «ya pagado» sin fuente ni bloqueo** (PLAN 202, 212). Recibido: `ordenes_compra_items.cantidad_recibida` o `sum(recepcion_items.cantidad)`; pagado: `sum(pagos.valor)` con `direccion='pago'`. Falta `select … for update` de la orden antes de validar (0017 lo hace con el pedido; el trigger de 0001:595-596 bloquea después de la validación). Aclarar cómo se suman filas repetidas de un mismo `orden_item_id` en la misma op.
3. **Orden de validación y precedencia de códigos sin definir.** Ambiguos: `recibir` en `recibida` con `items` vacío; sobre-recepción y falta de vencimiento a la vez (0008: cantidad, ítem `E_REF`, vencimiento, sobre-recepción); cancelar una `recibida` con pagos (`E_ESTADO` o `E_PAGO`); `pagar` en apertura con `pagos` vacío. Propuesta: forma → existencia (`E_REF`) → estado (`E_ESTADO`) → resto de campos (`DATOS_INVALIDOS`, `E_FECHA`, socio `E_REF`) → `E_VENCIMIENTO` → `E_SOBRE_RECEPCION` / `E_PAGO`.
4. **Sin nombres de función ni `tipos_op`.** ¿`op_orden_compra_recibir|pagar|cancelar` y tres `insert into tipos_op` al final, como 0008:258? Escribir el `search_path` (0008 usa `public, extensions`; 0013/0014 `public`). Decir que los privilegios los cubren los default privileges de 0014.
5. **Formato de entrada y salida incompleto.** ¿Se acepta `item` (posición) como en 0008? Fila sin `orden_item_id`: `DATOS_INVALIDOS` o `E_REF`. La salida `recibido` ¿lista solo los ítems tocados o todos?, ¿acumulado o delta? `pagado` ¿acumulado?, `saldo = total − pagado`. Orden con `deleted_at` = inexistente (`E_REF`). Tipos JSON de los números.
6. **Comportamiento con `id` repetido.** Hoy `unique_violation` se devuelve como `E_DUPLICADO` y `detener_cola` (0003:119-129; PLAN 230). Cerrar: `recepcion.id`/`recepcion_items.id`/`pagos.id` repetido (en otra orden o dentro del mismo arreglo), `id` no uuid, y el mismo `op_id` con payload distinto (devuelve lo guardado sin escribir).

## 🟡 Majors

7. «`ya_aplicada` solo si es el mismo `op_id`» (PLAN 219): el manejador no recibe el `op_id` (0003:106); lo decide `aplicar_ops` con `sync_ops`. El manejador solo responde `E_ESTADO`. Lo mismo para «idempotentes por op_id» (PLAN 194).
8. Fechas (PLAN 202, 211): «hoy en Bogotá» choca con 0008:119 (default = fecha de la orden, `timestamptz`); `pagar` no dice el default; 0017 precisa `date` con `at time zone 'America/Bogota'`. Definir tipo, default de cada op, límite «hasta mañana» y si una fecha anterior a la de la orden es válida.
9. `borrador` no se puede producir con las ops (`registrar` es atómico). Las pruebas deben insertar la orden directo (`trg_oc_nace_borrador`, 0013:16-25).
10. Cuentas por pagar y compras del periodo: `v_cuentas_por_pagar` (0012:9-18) incluye `recibida_parcial` con `o.total` completo; una `pedida` con anticipo no aparece. Decidir si el «saldo» es `total − pagado` y si se toca la vista (lista cerrada de objetos nuevos, PLAN 258).
11. Casos de prueba con datos: [E8]/RN-COM-01 (encargo de 20 und: recibir 8 → `recibida_parcial`, `en_camino` 12, `fisico` 8; recibir 13 → `E_SOBRE_RECEPCION` sin filas nuevas; recibir 12 → `recibida`; sobre-recepción acumulada y dentro de una sola op); RN-COM-02 (`E_VENCIMIENTO`, lote creado, lote reutilizado); costo promedio tras dos recepciones; `E_REF` (orden inexistente, ítem de otra orden, `pagado_por` no socio); `E_ESTADO`; apertura (`recibir`/`cancelar` `E_ESTADO`, `pagar` `E_PAGO` con «RN-COM-04»); RF-COM-05 (suma exacta, sobrepago sin escribir, parcial); RF-COM-08/RN-COM-03 (cancelar `pedida`, `borrador`; rechazo en `recibida_parcial`/`recibida`; pagos; motivo vacío; `eventos_estado`); atomicidad con `aplicar_ops`; idempotencia; cola (`registrar` + `recibir` + `pagar` en un arreglo; con `registrar` fallido `recibir` responde `E_REF`, `aplicar_ops` no se detiene); cargar migraciones 0001, 0002, 0003, 0007, 0008, 0011-0014 y 0017. «No se encola» de `cancelar` se prueba en el cliente.
12. `sync_pull` no necesita cambios (0017:276-295 ya devuelve recepciones y pagos embebidos; los hijos tocan al padre, 0002:33-41). Decirlo y fijar los asserts (orden `cancelada` en un pull posterior; `recepciones[].items` y `pagos` nuevos; `pagos` sin reembolsos).
13. Cliente no enumerado: `tiposOp.ts:60-67` solo registra cinco tipos; faltan tres entradas Zod (`recibir`/`pagar` con `admiteOffline: true`, `cancelar` con `false`) y el comentario de la línea 2. Decidir si entra en T-M1-19 o T-M5-02, junto con `TablaLocal` y el marcado `_pendiente`.

## 🟢 Nits

14. «`pedida` con alguna recepción» es imposible (0001:628); quitarla o declararla defensiva.
15. «Mismos códigos que `registrar`» no cubre `E_ESTADO`, que no existía en 0008. Dar una tabla de códigos con precedencia como la de 0017 (PLAN 245-251).
16. Sin `id`, el servidor genera y devuelve `recepcion_id`/`pago_ids`; no hay `item_ids` de recepción en la salida de `recibir`. Decidir.
17. Decir que `op_id` queda nulo en `ordenes_compra`, `recepciones` y `pagos` (como PLAN 171, 191, 253).
18. «El mismo mensaje de 0012» es literal `E_PAGO: una compra de apertura no admite pagos (RN-COM-04)` (0012:129): copiarlo. El trigger `pagos_no_apertura` (0012:50) lanza `RN-COM-04: …` sin prefijo `E_` y `aplicar_ops` lo volvería `ERROR_INTERNO` (0003:132): el manejador debe validarlo antes.

**Mínimo que debe añadir el documento:** tabla de errores con precedencia; fuentes de «ya recibido/pagado» y `for update`; formato y default de `fecha`; corrección del motivo (`eventos_estado`); nombres de función y `insert into tipos_op`; formato de salidas; lista de pruebas con datos; y si se toca o no el cliente, la vista de cuentas por pagar y `sync_pull`.
