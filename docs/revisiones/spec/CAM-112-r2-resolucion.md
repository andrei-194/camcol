# CAM-112 · Segunda ronda: resolución de los hallazgos de la etapa 9

Informes: `CAM-112-r2-implementation_readiness_report.md`, `CAM-112-r2-codebase_details_report.md`, `CAM-112-r2-style_report.md`. Sin Blocker. Criterio: KISS (AGENTS.md); solo se corrige lo que impide escribir la migración o la prueba sin adivinar.

| Hallazgo | Decisión | Qué se hizo |
|---|---|---|
| Fecha: `date` frente a `timestamptz`, formato, «mañana», fecha anterior a la orden (readiness 1, codebase 1) | PROPOSE FIX | PLAN: patrón de 0017 (`AAAA-MM-DD` de Bogotá, medianoche de Bogotá, falta → `now()`, tope mañana, anterior a la orden válida). |
| Prueba de dos sesiones en PGlite (readiness 2) | PROPOSE FIX | PLAN: va en `tests/integration/` con resultado esperado; PGlite cubre lo demás. |
| Motivo de cancelación (readiness 3) | PROPOSE FIX | PLAN: un solo `update` con `motivo_estado`; `btrim`; no texto → `DATOS_INVALIDOS`; prueba sobre `eventos_estado`. |
| Contratos del cliente (readiness 4) | PROPOSE FIX | PLAN: campos Zod mínimos y una línea de resumen por op. |
| Ids opcionales, `orden_item_id` ausente, `orden_id` no uuid (readiness 5) | PROPOSE FIX | PLAN. |
| Apertura: dónde va el `E_PAGO` (readiness 6, style 2, 5) | PROPOSE FIX | PLAN: justo tras el estado; frases reescritas. |
| Decimales en `valor` (readiness 7) | CONTEST | Se compara tal cual, como `registrar`; los pesos no llevan decimales en la UI. Queda escrito. |
| Salida de `recibir`, permisos (readiness 8) | PROPOSE FIX | PLAN: todos los ítems en orden de creación; sin `grant`. |
| Redacción: estados, fecha, `E_DUPLICADO`, idempotencia, lista de validaciones, términos (style 1-9, 11-18) | PROPOSE FIX | PLAN, SPEC y D-018 reescritos; «Requiere conexión» unificado. |
| D-018 contradice PLAN (style 3, 4), RF-COM-05 «vencimiento» (7), RF-COM-08 (12), D10 (19) | PROPOSE FIX | Corregidos. |
| Interbloqueo entre órdenes por artículo (codebase 3) | CONTEST | Defecto previo que ya afecta a `registrar`; no se agrava. Sin cambio. |
| Fecha del lote no sigue la de la recepción (codebase 4) | PROPOSE FIX (mínimo) | PLAN lo dice en una frase; el arreglo es otro ticket (anotado en D-018). |
