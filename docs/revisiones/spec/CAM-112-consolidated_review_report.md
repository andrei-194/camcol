# CAM-112 · Informe consolidado de la revisión EGM del diseño

Documento revisado: `docs/spec/PLAN.md` §4.3 «Operaciones posteriores de la orden» (líneas 194-222), con sus cambios hermanos en `SPEC.md`, `TASKS.md` y `DECISIONS.md` (D-018). Commit revisado: `3465913`. Modo: informe consolidado, ocho revisores de contexto limpio más la síntesis de la etapa 8.

## Veredicto

**El diseño no está listo para escribir la migración.** El esqueleto aguanta (tres ops separadas, contratos de entrada, triggers de 0001 sin cambios), pero hay tres Blocker y varios Major que obligan a reescribir el bloque de `cancelar`, la concurrencia y lo que se promete cuando una op offline falla. Cinco decisiones son del socio.

## Informes de origen

`docs/revisiones/spec/CAM-112-`: `zoom_out_report` (E5) · `inventive_catalyst_report` (E5) · `comprehension_report` (E6) · `design_report` (E7) · `structural_report` (E7) · `style_report` (E7/9) · `intermediate_zoom_out_report` (E8) · `implementation_readiness_report` (E9) · `codebase_details_report` (E9).

## Hallazgos consolidados

### 🔴 Blocker

| ID | Hallazgo | Origen | Acción propuesta |
|---|---|---|---|
| B1 | **Cancelar con pagos deja la orden atascada**: un encargo con anticipo que no se entrega queda `pedida` para siempre (`E_PAGO` y «fuera de la app» no tiene salida). `oc_transicion_valida` permite `pedida→cancelada` sin mirar pagos; RN-COM-03 solo habla de ítems recibidos; `E_PAGO` ya significa otra cosa en 0008. | zoom_out 2; catalyst 1; design 6, 11; codebase M4; style 1; comprehension 4 | **Decide el socio (D1).** Propuesta: permitir cancelar una `pedida` aunque tenga pagos; los pagos se conservan como salida de caja y el motivo documenta la pérdida; `cancelar` deja de usar `E_PAGO`. |
| B2 | **El motivo no queda en `motivo_estado`**: `trg_oc_estado` lo copia a `eventos_estado` y lo anula (0001:582-584); `sync_pull` no envía `eventos_estado`. Una prueba escrita según el texto falla. | zoom_out 5; design 4; readiness 1; codebase B1 | Corregir el texto: el motivo queda en `eventos_estado` (`entidad='orden_compra'`); validar `btrim` no vacío (`DATOS_INVALIDOS`); cómo lo ve la UI se decide en T-M5-02. |
| B3 | **Sin bloqueo de la orden**: dos `pagar` superan el total, dos `recibir` duplican stock, `cancelar` se cruza con `pagar`/`recibir`; los triggers lanzan mensajes sin código y salen como `ERROR_INTERNO`. | zoom_out 3; catalyst 3; design 1; readiness 2; codebase M2 | Las tres ops abren con `select … from ordenes_compra where id=… and deleted_at is null for update` y leen bajo bloqueo `cantidad_recibida` y `sum(pagos.valor)` (`direccion='pago'`); el manejador pre-valida lo que los triggers lanzan sin código. Una prueba de dos sesiones; sin triggers nuevos. |

### 🟡 Major

| ID | Hallazgo | Acción propuesta |
|---|---|---|
| M1 | **Op offline rechazada por la decisión de otro dispositivo, sin salida** (recibir/pagar contra una orden cancelada desde otro teléfono; dos pagos del saldo). Cola detenida y solo «descartar», que pierde el hecho. | Regla de cliente (T-M5-02): no ofrecer «Cancelar» con ops pendientes u orden aún en la outbox; ofrecer «Descartar» con sus dependientes. D-018 declara la carrera residual y su resolución manual. |
| M2 | **Cliente: `descartar` borra la orden completa y `_pendiente` guarda un solo `op_id`** (outboxRepo.ts:31-37, 71-76). | Una línea en PLAN: las ops posteriores no marcan `_pendiente` en la fila de la orden. El diseño de la fila local es parte de T-M5-02 (bloqueante para esa tarea, no para la migración). |
| M3 | **«`ya_aplicada` solo si es el mismo `op_id`»**: el manejador no recibe el `op_id`; lo decide `aplicar_ops` con `sync_ops`. Cancelar dos veces con `op_id` distintos (reintento tras timeout) mostraría error aunque ya se canceló. | Quitar la promesa de idempotencia del manejador; cancelar una ya cancelada devuelve éxito sin escribir; `op_id` queda nulo en `ordenes_compra`, `recepciones` y `pagos`; `id` repetido → `E_DUPLICADO` y cola detenida. |
| M4 | **Códigos y precedencia sin definir**; `E_ESTADO` no existe para compras. | Tabla breve de errores: forma → existencia/borrada (`E_REF`) → estado (`E_ESTADO`) → resto de campos (`DATOS_INVALIDOS`, `E_FECHA`, socio `E_REF`) → `E_VENCIMIENTO` → `E_SOBRE_RECEPCION`/`E_PAGO`; copiar el mensaje literal de apertura de 0012:129. |
| M5 | **Fecha por defecto**: «hoy en Bogotá» choca con 0008 (fecha de la orden); una op subida días después se fecharía al subir; `pagar` no dice su default. | Tipo `date`; el cliente siempre manda la del hecho; respaldo del servidor igual en `recibir` y `pagar`; tope «hasta mañana». |
| M6 | **Ramas muertas**: `borrador` y «`pedida` con alguna recepción» son inalcanzables (0001:628). | La regla de cancelar es `estado = 'pedida'`; `recibir`/`pagar` rechazan el resto con `E_ESTADO`. La apertura cae en `E_ESTADO` al recibir. |
| M7 | **Datos de la op incompletos**: nombres de función y `insert into tipos_op`; `search_path`; salidas (acumulado o delta; `saldo = total − pagado`); ids generados; filas repetidas del mismo `orden_item_id`; `orden_item_id` ausente. | Completar el contrato; la salida de `pagar` incluye el estado de la orden. |
| M8 | **Cliente fuera de la migración**: faltan tres entradas en `tiposOp.ts` (`cancelar` con `admiteOffline:false`), casos en `resumirOp` y actualizar AGENTS:91 y el comentario de `tiposOp.ts:2`. | Entran en T-M1-19. |
| M9 | **Reutilización**: la lógica de recepción y pago está copiada en 0008 y 0012. | 0018 con validaciones propias, sin tocar `registrar`; D-018 anota la duplicación como deuda consciente. |
| M10 | **Frase «la cola procesa en orden»** sobrestima al servidor: `aplicar_ops` no se detiene, solo marca `detener_cola`; la secuencia la garantiza el cliente. | Corregir PLAN 201. |
| M11 | **Redacción**: viñetas que mezclan siete reglas con códigos pegados a algunas; `E_PAGO` con tres causas; términos distintos para lo mismo; formato distinto al de los contratos vecinos; cabecera de PLAN (versión, fecha, rango D-) y línea «0001…0016» desactualizadas; TASKS sin «Prueba primero». | Reescribir el bloque con plantilla uniforme (estado, validaciones, efecto, salida), glosario en D-018 y cabeceras al día. |

### 🟢 Nit (al reescribir)

Tabla de tres ops al inicio; «Pruebas previstas (pendientes)» con rutas; aclarar que el reembolso de PLAN 220 no es el de 0017 (clientes); `pagado_por` vacío offline; verificar `[E1]`, `[E8]`, «regla 4», `D-005`; `T-M5-02` «Cierra la parte de interfaz de…»; enlazar DECISIONS:142 hacia D-018; aclarar que `sync_pull` y `v_cuentas_por_pagar` no se tocan y qué asserts hace la prueba de integración.

## Propuestas que NO se incorporan ahora (inflan el alcance)

Dos triggers nuevos y una prueba de dos sesiones por par · tablas `recepciones_locales`/`pagos_locales` (diseño de T-M5-02) · `advertencias: SOBREPAGO`, «convertir en compra de apertura» y «ajuste con motivo» · `cerrar_faltante` (op nueva, ticket aparte) · código de lote con secuencia (defecto previo de 0001, ticket aparte) · revocar `execute` de las `op_*` · `created_by` para `pagado_por` · gastos ligados a una orden cancelada · helpers compartidos con `registrar` · lista exhaustiva de casos de prueba dentro del PLAN.

## Decisiones del socio (bloquean la reescritura)

1. **D1 · Anticipo no entregado:** permitir cancelar una `pedida` con pagos (recomendado) o prohibirlo. El dinero perdido no aparece hoy en `v_cuentas_por_pagar` ni en `resumen_periodo` (ya ocurre con los encargos pagados por `registrar`). Si se prohíbe, hay que escribir cómo se cierra un anticipo; prohibir `pagar` antes de recibir no basta.
2. **D2 · Pago parcial con saldo:** el diseño admite saldo y SPEC/D-005/D-013 dicen compras de contado. ¿Se admite el anticipo en encargos y el saldo de una `pedida` debe aparecer algún día en cuentas por pagar?
3. **D3 · `pagar` sobre una orden cancelada:** rechazarla (más simple, `E_ESTADO`) o aceptarla como hecho consumado.
4. **D4 · Encargo `recibida_parcial` que nunca se completa:** infla `en_camino` y `disponible_para_prometer`; ¿se cierra con una op nueva en otro ticket?
5. **D5 · Trabajo en finca:** aceptar que cancelar solo funciona con conexión y que una op offline rechazada se resuelve a mano (descartar y registrar el hecho de nuevo).

## Matriz de trazabilidad (resumida)

| Consolidado | Informes de origen |
|---|---|
| B1 | zoom_out 2 · catalyst 1 · design 6, 11 · codebase M4 · style 1 · comprehension 4 |
| B2 | zoom_out 5 · design 4 · readiness 1 · codebase B1 |
| B3 | zoom_out 3 · catalyst 3 · design 1 · readiness 2 · codebase M2 |
| M1 | zoom_out 1 · catalyst 2 · design 3 · comprehension 6 |
| M2 | design 2 · codebase M3 |
| M3 | zoom_out 7 · catalyst 4 · comprehension 2 · style 2 · readiness 7 · codebase N2 · structural 6 · design 5 |
| M4 | comprehension 1 · style 6 · readiness 3, 15, 18 · codebase (E_ESTADO) |
| M5 | catalyst 6 · design 7 · readiness 8 · codebase N1 · comprehension 8 |
| M6 | zoom_out 6 · catalyst 7 · comprehension 5 · style 8 · design 6 · readiness 9, 14 · codebase M1 |
| M7 | readiness 4, 5, 16 · comprehension 10, 11 · style 5 |
| M8 | design 16 · readiness 13 · codebase (cliente) · catalyst 8 |
| M9 | zoom_out 4 |
| M10 | design 10 · style 9 |
| M11 | structural 1-5, 7-11 · style 3, 4, 10-21 |
