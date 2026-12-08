# CAM-112 · Etapa 5: zoom out

Revisor: `egm-zoom-out`. Veredicto: el diseño encaja en la arquitectura (las tres ops pasan por `aplicar_ops`, la idempotencia sale de `sync_ops`, el servidor decide) y resuelve el problema real. Tres ops separadas es lo más simple. Sin Blockers; cuatro Major y cuatro Nit.

## Major

1. 🟡 **Una op offline rechazada por una decisión online de otro dispositivo queda sin salida** (PLAN 201, 211, 215; RF-SYN-04/07). Escenario: sin señal en la finca se encolan `recibir` y `pagar`; desde la oficina otro socio cancela la orden (el servidor aún no ve recepciones ni pagos). Al subir, ambas dan `E_ESTADO`, la cola se detiene y solo se puede descartar: el hecho físico (mercancía, dinero) no se puede registrar. Igual con dos dispositivos que pagan el saldo (`E_PAGO`). Recomendación: que el cliente no ofrezca «Cancelar» si hay ops pendientes de esa orden, o documentar la resolución (descartar y registrar de nuevo) en D-018.
2. 🟡 **El anticipo a un encargo deja la orden atascada** (PLAN 212, 220; D-018; RF-COM-08). Se paga un anticipo con `pagar`, el campesino no entrega, `cancelar` da `E_PAGO` y «resuélvalo fuera de la app» no tiene salida: la orden queda `pedida` con saldo abierto en `v_cuentas_por_pagar`. Alternativas: (a) permitir cancelar con pagos (quedan como egreso, sin reembolso; confirmar cómo `resumen_periodo` los cuenta); (b) prohibir `pagar` hasta que haya recepción, salvo en las compras inmediatas. Si se mantiene, declararlo como riesgo conocido en SPEC.
3. 🟡 **Falta el bloqueo de la orden en `pagar` y la pre-validación de `recibir`** (PLAN 202, 212). Ningún trigger limita la suma de pagos al total; dos `pagar` simultáneos de 80 sobre un saldo de 100 pasan ambos (160 de 100). Exigir `select … from ordenes_compra where id = … for update` antes de sumar. El trigger de recepción (0001:595-605) lanza excepciones sin código, así que sin pre-validación saldrían como `ERROR_INTERNO` y no `E_SOBRE_RECEPCION`. Añadir prueba de dos `pagar` consecutivos que juntos exceden el total.
4. 🟡 **No se dice cómo se reutiliza la lógica de recepción y pago** (PLAN 202, 211). Está incrustada en `op_orden_compra_registrar` (0008:113-183, 230-250) y 0012 la copió. Definir en 0018 funciones internas compartidas y decidir si `registrar` las usa (tercer `create or replace`, riesgo de regresión) o anotar la deuda consciente (AGENTS: no mezclar refactor y funcionalidad).

## Nit

5. 🟢 `motivo_estado`: el trigger `trg_oc_estado` copia el motivo a `eventos_estado` y deja la columna nula (0001:582-584); `sync_pull` no expone esa tabla. Corregir el texto y decidir cómo llega el motivo al detalle.
6. 🟢 Ramas imposibles: `registrar` pasa la orden a `pedida` en la misma op, así que `borrador` nunca existe; y «`pedida` con alguna recepción» es imposible (el trigger la pasa a `recibida_parcial`, 0001:628). La regla real de cancelar es `estado = 'pedida'`.
7. 🟢 «Mismo `op_id`»: el manejador no recibe el `op_id`; lo resuelve el núcleo con `sync_ops`. Reformular sin sugerir que el manejador compara ids.
8. 🟢 Pruebas: añadir cancelar con un pago, concurrencia de `pagar` y `recibir` sobre una orden cancelada con op en cola; todas en rojo primero.

**Sobra:** la rama `borrador` y la de «pedida con recepción». **Falta (grande):** salida para el anticipo no cumplido y regla para la op offline rechazada por otro dispositivo. **Falta (menor):** bloqueo y reutilización.
