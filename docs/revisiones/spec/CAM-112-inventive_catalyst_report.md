# CAM-112 · Etapa 5: contradicciones y transformaciones

Revisor: `egm-inventive-catalyst`. Alcance: `PLAN.md:194-222`, SPEC, DECISIONS, AGENTS y migraciones 0001, 0003, 0005. 7 contradicciones y 3 nits (en el informe original; aquí 9 hallazgos).

## 🔴 Blocker

1. **«Una orden con pagos no se cancela» deja un callejón sin salida** (PLAN 220, SPEC 128, D-018). Encargo `pedida` de $800.000 con anticipo de $300.000; el proveedor no entrega; `cancelar` da `E_PAGO` y «fuera de la app» no puede cerrar la orden. Contradicciones: `oc_transicion_valida` (0001:527) permite `pedida → cancelada` sin mirar pagos y la RLS deja saltarse el manejador con un `update` directo; RN-COM-03 (SPEC 208) solo habla de ítems recibidos; `E_PAGO` ya significa «pago distinto del total» en 0008. **Transformación:** permitir cancelar con pagos; los pagos se conservan como salida de caja y el `motivo` documenta la pérdida; desaparece `E_PAGO` de `cancelar`. Costo: comprobar que `resumen_periodo` y las vistas de caja no filtren por estado de la orden.
2. **«Cancelar solo con conexión» choca con la cola offline** (PLAN 196, 206, 215; SPEC §10.1). La socia A encola `pagar` y `recibir` sin señal; el socio B cancela; al subir, ambas dan `E_ESTADO` y la cola se detiene (0003). **Transformación:** el cliente deshabilita «Cancelar» si la orden tiene filas `_pendiente` u ops en la outbox; `pagar` acepta una orden `cancelada` (un pago es un hecho consumado); `recibir` sobre cancelada sigue siendo `E_ESTADO` pero debe aparecer en Pendientes con «descartar» o «revisar». Queda una carrera residual entre dispositivos.

## 🟡 Major

3. **Sin bloqueo de orden, `E_SOBRE_RECEPCION` no se sostiene entre dispositivos** (PLAN 202). Dos teléfonos reciben 10 de 10 a la vez y quedan 20. Los tres manejadores bloquean la orden con `for update` antes de validar (como 0017 con el pedido); eso serializa también `cancelar` frente a `recibir` y `pagar`.
4. **Idempotencia por `op_id` que el manejador no recibe** (PLAN 194, 219). La da `sync_ops` antes del manejador. Borrar la frase de `ya_aplicada` en `cancelar`, no prometer idempotencia propia del manejador, copiar a 0018 la nota de 0009 sobre `op_id` nulo. Un `id` de fila repetido con otro `op_id` da `E_DUPLICADO` (PLAN 230) y afecta a los `id` opcionales que manda el cliente offline.
5. **Cancelar una orden que solo existe en el teléfono** (PLAN 215, 201). `registrar` sigue en la outbox; el servidor no tiene la orden y responde `E_REF`. En ese caso «Cancelar» se convierte en «Descartar» con `pendientesService.descartar`; las ops dependientes se descartan también.
6. **La fecha por defecto de una op offline es la de subida, no la del hecho** (PLAN 202, 211, 189). El cliente siempre debe mandar `fecha` en las ops encolables; el default del servidor es solo respaldo y se define igual en `recibir` y `pagar`.

## 🟢 Nit

7. «`pedida` con alguna recepción» es inalcanzable (PLAN 219); basta «`borrador` o `pedida`» o dejarlo como comprobación defensiva y decirlo.
8. AGENTS regla 6 y D-009 deben decir expresamente que «la compra» incluye recibir y pagar posterior, y que `cancelar` queda fuera como «anular».
9. `pagar` offline: sin socios en caché `pagado_por` viaja vacío; aclararlo.

## Lo que cuadra

Compra inmediata ya recibida y pagada: `recibir` da `E_ESTADO` y un pago extra da `E_PAGO` (con saldo 0 el mensaje debería decirlo). Apertura coherente. La outbox es FIFO, pero «Subir seleccionados» permite subir `recibir` sin su `registrar` (`E_REF`, cola detenida): la UI debe seleccionar las dependientes. D-005 se relaja para encargos; decirlo en D-018.
