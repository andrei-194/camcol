# CAM-112 · Etapa 6: prueba de comprensión

Documento revisado: `docs/spec/PLAN.md` líneas 194-222 (§4.3, «Operaciones posteriores de la orden») y fila `0018` (línea 116). Revisor: `egm-comprehension` (contexto limpio, lee solo el documento).

## What this proposes

Se propone la migración `0018_ops_orden_compra` (T-M1-19, CAM-112, pendiente). Añade tres operaciones para lo que ocurre después de crear una orden de compra: `orden_compra.recibir`, `orden_compra.pagar` y `orden_compra.cancelar`. Existen para que nadie escriba directo en `recepciones`, `pagos` ni `ordenes_compra` (regla 4). Las tres usan `SECURITY INVOKER`, `search_path` fijo, los mismos códigos de error que `orden_compra.registrar` e idempotencia por `op_id`.

- **Recibir** acepta una orden `pedida` o `recibida_parcial`. Valida cada fila: pertenece a la orden, cantidad mayor que 0, no se recibe más de lo pedido, fecha de vencimiento si el artículo la exige. Los triggers de 0001 calculan lotes, stock, costo promedio y estado. Funciona sin conexión.
- **Pagar** acepta una orden que no esté `cancelada` ni `borrador`. Lo pagado más lo de esta op no puede superar el total, pero el saldo puede quedar pendiente. Funciona sin conexión.
- **Cancelar** solo con conexión, nunca se encola. Solo cancela `borrador` o `pedida` sin recepciones, exige `motivo` y rechaza si la orden ya tenía pagos.

## How the existing system works, per this document

El cliente manda una cola de ops `{op_id, tipo, datos}` a `aplicar_ops`. El servidor las procesa en orden, cada una en su savepoint; un fallo deshace solo esa op. El estado queda en `sync_ops`, y repetir un `op_id` devuelve `ya_aplicada`. Si una op termina en `revision` o `error`, `detener_cola` es `true` y el cliente deja de enviar hasta que el usuario resuelva. `orden_compra.registrar` crea la orden y opcionalmente la recibe y la paga. La modalidad `apertura` nace recibida y no admite pagos. `sync_pull` devuelve la orden con recepciones y pagos embebidos.

## Hallazgos

| # | Prio | Líneas | Hallazgo |
|---|---|---|---|
| 1 | 🟡 Major | 194, 201, 202, 213, 219 | Los códigos (`E_ESTADO`, `E_REF`, `E_PAGO`…) se usan sin tabla propia; no queda claro si `E_PAGO` es un solo código con varios significados. La línea 213 cita «el mismo mensaje de 0012» que no está en el documento. |
| 2 | 🟡 Major | 219 | «Ya cancelada → `ya_aplicada` solo si es el mismo `op_id`» choca con la regla general (línea 129): cualquier `op_id` repetido ya devuelve `ya_aplicada`. No se aclara qué pasa si el mismo usuario cancela dos veces con `op_id` distintos. |
| 3 | 🟡 Major | 219, 215 | «Solo con conexión, nunca se encola» no dice quién lo impone (cliente o servidor), qué ve el usuario sin conexión, ni qué pasa con una orden creada offline que aún no subió. |
| 4 | 🟡 Major | 219-220 | Una `pedida` con pagos y sin recepciones cumple la regla de 219 pero la rechaza 220 con `E_PAGO`. No se dice el orden de las comprobaciones ni qué código gana. |
| 5 | 🟡 Major | 201, 211, 219 | `borrador` aparece sin definir cuándo existe ni cómo se llega a él. |
| 6 | 🟡 Major | 201, 212 | Las validaciones offline dependen de datos del servidor (ya recibido, ya pagado, total). No se dice qué ve el usuario si la op falla luego (p. ej. `E_SOBRE_RECEPCION` desde otro dispositivo) ni si puede descartarla. |
| 7 | 🟢 Nit | 194 | «`id` opcional en las filas nuevas»: no dice qué filas ni qué pasa si el `id` ya existe con otro contenido. |
| 8 | 🟢 Nit | 202 | `E_FECHA`: no dice si «hoy en Bogotá» se calcula en servidor o cliente. |
| 9 | 🟢 Nit | varios | `[E8]`, `RN-COM-xx`, `RF-COM-08`, `D-005`, `D-009`, «regla 4», `motivo_estado` sin definir en el tramo. |
| 10 | 🟢 Nit | 203 | En la salida de recibir, `estado` y `cantidad_recibida` no dicen si son de la orden o de la op, ni si acumulan. |
| 11 | 🟢 Nit | 213 | En la salida de pagar, `pagado` y `saldo` no dicen si son acumulados. |
| 12 | 🟢 Nit | 222 | No hay criterio de aceptación de la migración. |
| 13 | 🟢 Nit | 220 | «No hay reembolso a proveedores» frente a `0017_reembolsos`: aclarar que 0017 es de clientes. |
