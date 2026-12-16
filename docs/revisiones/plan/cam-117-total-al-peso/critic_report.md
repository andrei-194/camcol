# CAM-117 · Etapa 7: crítica

Alcance: `docs/spec/PLAN.md:357-364`. Revisores: `egm-design`, `egm-structural`, `egm-style` (estándar `feature-spec-standard`). Análisis estático. `egm-style` leyó `zoom_out_report.md`, así que su Blocker y su Major no cuentan como confirmación independiente; `egm-design` llegó a ambos por su cuenta.

**Veredicto: no pasa.** 1 Blocker, 1 Major, 8 Nit (consolidados).

| Id | Sev. | Línea | Hallazgo | Revisor |
| --- | --- | --- | --- | --- |
| design-1-1 | Blocker | 357-363 | `trg_pv_estado` (`0001:481-489`) recalcula el total sin redondear: con redondeo hacia abajo el pedido no se puede finalizar. Reemplazarlo (con `set search_path = public`) y probar el caso 14.249,05. | design, style |
| design-1-2 | Major | 361 | «Con cobros enteros» no está garantizado (`pagos.valor` es `numeric(14,2)`): un cobro directo con centavos aborta la migración con `E_TOTAL`, o deja un saldo que no se puede completar. Decidir qué se hace. | design, style |
| design-1-3 | Nit | 363 | La diferencia del desglose es de 0,50 como máximo; los documentos no cuadran sin línea de ajuste. | design, style |
| design-1-4 | Nit | 357-364 | Faltan riesgos y despliegue: migración de datos solo hacia adelante; PWA en caché muestra la vista previa con centavos. | design |
| structural-1-1 | Nit | 357 | Ubicación: es una regla transversal, no un payload; va junto a «Validaciones del servidor». | structural |
| structural-1-2 | Nit | 357 | Falta remitir a las alternativas descartadas de D-029. | structural |
| structural-1-3 | Nit | 363 | Rotular «Límites conocidos». | structural |
| structural-1-4 | Nit | 361 | «(regla 8)» → «regla 8 de `AGENTS.md`». | structural, style |
| style-1-1 | Nit | 357 | «podía quedar» → «puede quedar»; «con 5 % de descuento». | style |
| style-1-2 | Nit | 359-361 | «la mitad se aleja de cero» → «la mitad sube» (como SPEC); antecedente de «lo»; «recalcula lo mismo». | style |

Fuera del rango (línea 367): `0003` ya está cargada en `paridad.test.ts`; solo faltan `0019` y `0021` (se resuelve en la etapa 9 o con esta ronda).

Verificado por el agente principal: design-1-1 (`supabase/migrations/0001_core.sql:484-488`, sin reemplazo posterior).
