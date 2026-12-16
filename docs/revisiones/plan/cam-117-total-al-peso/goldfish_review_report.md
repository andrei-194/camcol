Status: resolved (auto accept, 2026-12-14; correcciones 1-9 aplicadas, 10-11 descartadas)

# Goldfish Annotated Review Report

**Target:** `docs/spec/PLAN.md` (357-369). Reúne los hallazgos de las etapas 5, 6 y 7.

## Prioritized Findings & AI Suggestions

### 1. [design, zoom-out, catalyst, style] Severity: Blocker · `trg_pv_estado` usa el total sin redondear
* **Affected Scope:** PLAN.md 357-366.
* **Discrepancy:** `0001_core.sql:481-489` recalcula el total sin redondear al finalizar.
* **Rationale:** con redondeo hacia abajo (14.249,05) el pedido no se puede finalizar.
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** `0021` crea `pv_total(subtotal, descuento, impuestos, envio)` (`immutable`, redondea al peso) y la usan `trg_pv_totales`, `trg_pv_estado` (reemplazado, con `set search_path = public`) y las dos ops. Prueba: finalizar por `cambiar_estado` el caso 14.249,05.

### 2. [design, zoom-out, catalyst, style] Severity: Major · «con cobros enteros» no está garantizado
* **Affected Scope:** PLAN.md 361.
* **Discrepancy:** `pagos.valor` es `numeric(14,2)` y la escritura directa admite centavos (D-027).
* **Rationale:** un cobro con centavos puede abortar la migración o dejar un saldo que no se puede completar.
* **AI Suggestion:** PROPOSE FIX (sin `check` nuevo; aún no hay producción con datos reales)
* **Proposed Edit:** declarar que en ese caso la migración aborta con `E_TOTAL` sin aplicar nada y se corrige el cobro antes; dar la consulta (`valor <> trunc(valor)`); anotar como límite conocido que un cobro directo con centavos deja saldo sin cobrar.

### 3. [comprehension] Severity: Major · no se explica cómo hay pedidos cerrados con centavos
* **Scope:** 359, 366. **AI Suggestion:** PROPOSE FIX
* **Change:** «solo posible con cobros insertados por SQL directo antes de 0020; la prueba lo construye forzando el estado».

### 4. [comprehension] Severity: Major · la condición de `E_TOTAL` no se enuncia
* **Scope:** 359-361. **AI Suggestion:** PROPOSE FIX
* **Change:** «`E_TOTAL`: el total no puede quedar por debajo de lo cobrado neto».

### 5. [comprehension] Severity: Major · justificación de la excepción confusa
* **Scope:** 359. **AI Suggestion:** PROPOSE FIX
* **Change:** explicar que `pv_candado` (candado de 0011 sobre pedidos cerrados) corre antes que el trigger `pv_totales` y no detectaría el cambio.

### 6. [comprehension, zoom-out, structural, design] Severity: Major · instrucción de `paridad.test.ts` errónea
* **Scope:** 367. **AI Suggestion:** PROPOSE FIX
* **Change:** «añadir `0019` y `0021` a las migraciones de `paridad.test.ts`» (`0003` ya está).

### 7. [design, catalyst, style] Severity: Nit · desglose frente a total
* **AI Suggestion:** PROPOSE FIX. «hasta 0,50 pesos»; la línea «Ajuste por redondeo» en remisión y factura se decide en T-M4-07 (CAM-60).

### 8. [design] Severity: Nit · faltan riesgos y despliegue
* **AI Suggestion:** PROPOSE FIX. La migración modifica datos y es solo hacia adelante; una PWA sin actualizar solo difiere en la vista previa (≤ 0,50), el servidor decide.

### 9. [structural, style, comprehension] Severity: Nit · redacción y referencias
* **AI Suggestion:** PROPOSE FIX. «puede quedar»; «con 5 % de descuento»; «la mitad sube»; quitar «recalcula lo mismo»; «regla 8 de `AGENTS.md`»; rótulo «Límites conocidos»; remitir a D-029 por las alternativas; «14.249,50».

### 10. [structural] Severity: Nit · ubicación de la subsección
* **AI Suggestion:** DECLINE. Junto a `pago.cobrar` se lee con el problema que resuelve.

### 11. [comprehension] Severity: Nit · `sync_pull`, «op», `dividirRedondeado` sin glosa
* **AI Suggestion:** DECLINE. Están definidos en el resto de `PLAN.md` y en el código citado.
