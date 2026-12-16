# CAM-112 · Etapas 7 y 9: redacción técnica

Revisor: `egm-style`. Alcance: `PLAN.md:194-222`, `SPEC.md` (123, 125, 128, 287) y D-018 (`DECISIONS.md:453-458`). Nota del revisor: no encontró las filas nuevas de §10.1 con esos nombres de operación (las filas que agregué se llaman «Recibir (parcial o total) un encargo o pagar una compra ya registrada» y «Cancelar una orden de compra», sin el nombre de la op); no las evaluó.

## Hallazgos

| # | Prio | Ubicación | Hallazgo y propuesta |
|---|---|---|---|
| 1 | 🔴 Blocker | PLAN 219-220, SPEC 128, DECISIONS 456-457 | Contradicción en cancelar con pagos: una `pedida` sin recepciones y con pagos cumple 219 y falla 220; no se sabe qué se evalúa primero. Propuesta: condiciones en orden: (1) existe (`E_REF`); (2) estado `borrador` o `pedida` sin recepciones (`E_ESTADO`); (3) sin pagos `direccion = 'pago'` (`E_PAGO`). `motivo` obligatorio, vacío → `DATOS_INVALIDOS`. Los pagos no se borran ni reembolsan. |
| 2 | 🔴 Blocker | PLAN 219 | La regla de idempotencia de `cancelar` mezcla dos reglas. Propuesta: «Reenvío con el mismo `op_id`: `ya_aplicada`. Orden ya cancelada con otro `op_id`: `E_ESTADO`.» Indicar en qué columna se guarda ese `op_id` (PLAN 191 dice que `ordenes_compra.op_id` queda nulo). |
| 3 | 🟡 Major | PLAN 202 | La viñeta de recibir junta siete reglas. Partir en lista, una regla por línea, y dar código a «`items` no vacío» y «`cantidad > 0`» (probablemente `DATOS_INVALIDOS`). |
| 4 | 🟡 Major | PLAN 211 | Igual en `pagar`: cinco validaciones, solo `medio` con código. Dar código a `pagos` no vacío y `valor > 0`. Aclarar si `registrar` puede pagar una `borrador`. |
| 5 | 🟡 Major | PLAN 212, SPEC 125 | «No puede superar el total»: definir contra qué total y qué suma; definir `pagado` y `saldo` de la salida; aclarar si los reembolsos restan. |
| 6 | 🟡 Major | PLAN 212, 213, 220 | `E_PAGO` cubre tres causas (supera total, apertura, cancelar con pagos). Decirlo en una línea. |
| 7 | 🟡 Major | PLAN 204 | La frase de la apertura repite la regla de 201. Borrarla o reducirla. |
| 8 | 🟡 Major | PLAN 201, 211, 219 | `borrador` sin definir: decir cuándo existe o quitar la mención. |
| 9 | 🟡 Major | PLAN 201 | La frase de la cola «en orden» oculta qué pasa si `registrar` falla (la op posterior daría `E_REF`). Verificar contra la cola antes de afirmarlo. |
| 10 | 🟡 Major | PLAN 194 | «`id` opcional en las filas nuevas»: nombrar las filas (`recepcion`, ítem de recepción, `pago`) y el propósito. |
| 11 | 🟡 Major | PLAN 194 | «Mismos códigos que `registrar`»: `cancelar` usa `E_PAGO` en un caso nuevo. Decir «no añaden códigos nuevos» si es verdad. |
| 12 | 🟡 Major | PLAN 222 | Las pruebas están en presente aunque son pendientes. Escribir «Pruebas previstas (pendientes)». |
| 13-15 | 🟡 Major | DECISIONS D-018 | Oraciones largas que mezclan hallazgo, razón y cita; «con motivo, y solo sin recepciones ni pagos» contradice el orden del hallazgo 1; «Pagos y cancelación» mezcla dos decisiones bajo un mismo encabezado. |
| 16 | 🟢 Nit | SPEC/PLAN/DECISIONS | Términos: «OC», «orden», «orden de compra», «compra»; «encargo» frente a «pedido». |
| 17 | 🟢 Nit | PLAN 194-220 | Negritas decorativas («después», «en orden», «de esta orden», «total», «no»); «nunca se encola» repite «solo con conexión». |
| 18 | 🟢 Nit | PLAN 196, 206, 215, 222 | «Funciona offline» frente a «sin conexión»; definir «embebidos»; indicar el valor del `search_path`. |
| 19 | 🟢 Nit | PLAN 201 | Poner los estados en código; evitar paréntesis anidados con dos puntos. |
| 20 | 🟢 Nit | PLAN 202, 212 | Mover las referencias entre paréntesis al final de la regla. |
| 21 | 🟢 Nit | varios | Verificar que `[E1]`, `[E8]`, `RN-COM-01..04`, `D-005`, `D-009` y «regla 4» existen. |
