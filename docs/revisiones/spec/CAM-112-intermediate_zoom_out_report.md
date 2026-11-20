# CAM-112 · Etapa 8: zoom out intermedio (síntesis de las ocho etapas)

Revisor: `egm-zoom-out`, con los ocho informes a la vista.

**Veredicto.** El esqueleto del diseño sigue en pie. Hay que rehacer el bloque de `cancelar`, la concurrencia y el comportamiento del cliente cuando una op falla. Los informes suman unos 70 hallazgos, pero casi todos son diez problemas vistos desde ángulos distintos; varios arreglos propuestos agrandan el diseño sin necesidad.

## 1. Señales fuertes (mismo hallazgo en varios informes)

| Tema | Informes | Qué se deduce |
|---|---|---|
| Cancelar con pagos deja la orden atascada (anticipo no entregado) | zoom_out 2, catalyst 1, design 6 y 11, codebase M4, style 1, comprehension 4 | Problema de producto central |
| Falta `for update` sobre la orden | zoom_out 3, catalyst 3, design 1, readiness 2, codebase M2 | Técnico y barato |
| Op offline rechazada por decisión de otro dispositivo, sin salida | zoom_out 1, catalyst 2, design 3, comprehension 6 | Carrera inevitable: decidir qué se promete |
| «Queda en `motivo_estado`» es falso (va a `eventos_estado`) | zoom_out 5, design 4, readiness 1, codebase B1 | Error de hecho |
| «`ya_aplicada` solo si es el mismo `op_id`» (el manejador no recibe el `op_id`) | siete informes | Corrección de texto |
| Ramas muertas: `borrador` y «`pedida` con recepción» | siete informes | Se borran |
| Fecha por defecto (subida, orden u hoy en Bogotá) | cinco informes | Regla única |
| Triggers sin código → `ERROR_INTERNO` | zoom_out 3, design 1, readiness 18, codebase | El manejador pre-valida |
| Fila local `_pendiente` y `descartar` rompen la orden en el cliente | design 2, codebase M3 | Real, pero del cliente (T-M5-02) |
| Faltan entradas de `tiposOp.ts` y `resumirOp` | design 16, readiness 13, codebase | Pequeño y mecánico |

## 2. Contradicciones entre arreglos propuestos

1. **Cancelar con pagos.** catalyst: permitirlo y quitar `E_PAGO`. style y readiness: conservar `E_PAGO` y fijar el orden. zoom_out (b): prohibir `pagar` antes de recibir (no cierra el agujero: `registrar` ya admite pagos en encargos, PLAN 188). design: `cerrar_faltante` o «anticipo por recuperar». Solo permitir cancelar con pagos lo cierra de verdad; el costo (el anticipo perdido no aparece en `v_cuentas_por_pagar` ni `resumen_periodo`) ya existe hoy con los encargos pagados por `registrar`.
2. **`pagar` sobre una orden cancelada.** catalyst: aceptarla (hecho consumado). design y el PLAN actual: rechazarla con `E_ESTADO`. Si se permite cancelar con pagos, aceptarla es coherente, pero cambia la semántica de «cancelada»: decide el socio.
3. **Cancelar dos veces.** design: éxito idempotente (el reintento tras timeout genera otro `op_id`, writer.ts:109-110). style/catalyst/readiness/codebase: `E_ESTADO`. Recomendación: éxito idempotente sin campo nuevo.
4. **Dónde vive la invariante.** design: dos triggers (la RLS permite escribir directo). Los demás: `for update` en el manejador. `registrar` ya tiene sus reglas solo en la función y 0017 solo cubre ventas: el manejador con `for update` basta.
5. **Cliente.** design: `recepciones_locales`/`pagos_locales`. catalyst: bloquear «Cancelar» con ops pendientes. Son niveles distintos: lo de catalyst es regla de UI barata; lo de design es una tabla nueva (T-M5-02).

## 3. Inflación de alcance (no incorporar ahora; AGENTS: nada que no se necesite hoy)

- Dos triggers nuevos y una prueba de dos sesiones por cada par: basta una prueba de dos sesiones sobre el `for update`.
- `recepciones_locales`/`pagos_locales`: diseño de cliente, pertenece a T-M5-02.
- `advertencias: SOBREPAGO`, «convertir en compra de apertura», «ajuste con motivo»: tres mecanismos para una carrera rara. Bastan el bloqueo en la UI y una nota de resolución manual.
- `cerrar_faltante`: op nueva, ticket aparte.
- Código de lote con secuencia: defecto previo de 0001 que afecta también a `registrar`; ticket aparte.
- Revocar `execute` de las `op_*`, `created_by` para `pagado_por`, gastos ligados a la orden cancelada: ya existen como patrón y no son de 0018.
- Lista exhaustiva de casos de prueba dentro del PLAN: va en el archivo de pruebas.
- Tabla resumen, plantilla de viñetas, glosario, H4: cosmética; al reescribir el bloque, sin ampliar contenido.
- Funciones auxiliares compartidas con `registrar`: un tercer `create or replace` arriesga regresión y mezcla refactor con funcionalidad; 0018 lleva sus validaciones propias y D-018 anota la duplicación como deuda consciente.

## 4. Qué sigue en pie y qué se rehace

**Sigue:** tres ops separadas y el contrato JSON de entrada; `recibir` por `orden_item_id` sobre `pedida` y `recibida_parcial`; estado, lotes, stock y costo fijados por los triggers de 0001; `pagar` con arreglo, saldo posible y apertura rechazada; `cancelar` solo con conexión y con motivo; `SECURITY INVOKER`; `sync_pull` sin cambios; el modelo de cola `aplicar_ops`.

**Se rehace:** todo el bloque de `cancelar` (precondiciones, idempotencia, motivo, pagos); los `E_*` y su precedencia; la concurrencia; la regla de fecha; la frase «la cola procesa en orden»; lo que se promete sobre fallos offline.

## 5. Conjunto mínimo de cambios al diseño

- 🔴 **1. Cancelar con pagos (decide el socio).** Propuesta: permitir cancelar una `pedida` aunque tenga pagos; los pagos se conservan como salida de caja y el motivo documenta la pérdida; `cancelar` deja de usar `E_PAGO`. Declarar en D-018 la limitación (ese dinero no entra en `resumen_periodo` ni `v_cuentas_por_pagar`); no tocar vistas ahora. Alternativa: prohibirlo y escribir cómo se cierra un anticipo.
- 🔴 **2. Motivo.** El manejador hace `UPDATE … estado='cancelada'`; el motivo queda en `eventos_estado` (`entidad='orden_compra'`); validar `btrim` no vacío (`DATOS_INVALIDOS`); `motivo_estado` queda nula; cómo lo ve la UI se decide en T-M5-02, sin columna nueva.
- 🔴 **3. Concurrencia.** Las tres ops abren con `select … from ordenes_compra where id=… and deleted_at is null for update` y leen bajo el bloqueo `cantidad_recibida` y `sum(pagos.valor)` con `direccion='pago'`. Sin triggers nuevos; una prueba de dos sesiones.
- 🟡 **4. Idempotencia y `op_id`.** Quitar la promesa de idempotencia del manejador (la da `sync_ops`); `op_id` queda nulo en `ordenes_compra`, `recepciones`, `pagos`; un `id` repetido da `E_DUPLICADO` y detiene la cola; cancelar una ya cancelada devuelve éxito sin escribir.
- 🟡 **5. Tabla breve de errores con precedencia:** forma → existencia/borrada (`E_REF`) → estado (`E_ESTADO`) → resto de campos (`DATOS_INVALIDOS`, `E_FECHA`, socio `E_REF`) → `E_VENCIMIENTO` → `E_SOBRE_RECEPCION`/`E_PAGO`. `E_ESTADO` es código nuevo para compras; `E_PAGO` cubre sobrepago y apertura con el mensaje literal de 0012; el manejador pre-valida lo que los triggers lanzan sin código; quitar `borrador` y «`pedida` con recepción» (la regla de cancelar es `estado = 'pedida'`).
- 🟡 **6. Fecha.** Tipo `date`; el cliente siempre manda la del hecho; respaldo del servidor: hoy en Bogotá, igual en `recibir` y `pagar`; tope «hasta mañana». Contradice el default de 0008 (fecha de la orden): decirlo.
- 🟡 **7. Fallos offline por otro dispositivo.** Sin mecanismo nuevo en servidor: regla de cliente (no ofrecer «Cancelar» con ops pendientes o la orden aún en la outbox; ofrecer «Descartar» con sus dependientes), a T-M5-02; D-018 declara la carrera residual y su resolución manual; corregir PLAN 201 (la garantía de orden es del cliente).
- 🟡 **8. Cliente fuera de 0018.** Una línea: las ops posteriores no deben marcar `_pendiente` en la fila de la orden (bloqueante para T-M5-02, no para la migración). En T-M1-19 entran solo las tres entradas de `tiposOp.ts` (`cancelar` con `admiteOffline:false`) y los casos de `resumirOp`; actualizar AGENTS:91 y el comentario de `tiposOp.ts:2`.
- 🟡 **9. Datos de la op.** Nombres `op_orden_compra_recibir|pagar|cancelar` con su `insert into tipos_op`; salidas definidas (acumulado o delta; `saldo = total − pagado`); ids generados devueltos si no se pasan; sumar filas repetidas del mismo `orden_item_id`; la salida de `pagar` incluye el estado.
- 🟡 **10. Reutilización.** 0018 con validaciones propias, sin tocar `registrar`; D-018 anota la duplicación como deuda consciente.
- 🟢 Nits al reescribir: tabla de tres ops y plantilla de viñetas; cabecera de PLAN (v1.2, fecha, D-009 a D-018) y la línea «0001…0016»; «Pruebas previstas (pendientes)»; glosario; aclarar que el reembolso del PLAN 220 no es el de 0017; verificar `[E1]`, `[E8]` y «regla 4»; revisar las filas de SPEC §10.1; `pagado_por` vacío offline.

## 6. Decisiones que solo puede tomar el socio

1. **Anticipo no entregado:** permitir cancelar con pagos (recomendado) o prohibirlo; es contabilidad: el dinero perdido no aparece hoy en ningún reporte.
2. **Pago parcial con saldo:** SPEC/D-005/D-013 dicen compras de contado y el diseño admite saldo; decidir si se admite el anticipo en encargos y si el saldo de una `pedida` debe aparecer algún día en cuentas por pagar.
3. **`pagar` sobre una orden cancelada:** rechazarla (más simple) o aceptarla como hecho consumado.
4. **Encargo `recibida_parcial` que nunca se completa:** infla `en_camino` y `disponible_para_prometer`; decidir si se cierra con una op nueva (`cerrar_faltante`) en otro ticket.
5. **Trabajo en finca:** aceptar que cancelar solo funciona con conexión y que una op offline rechazada se resuelve a mano.
