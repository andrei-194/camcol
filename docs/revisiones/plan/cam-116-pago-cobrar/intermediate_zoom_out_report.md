# Etapa 8 · Zoom out intermedio · PLAN.md §4.3, `pago.cobrar` (líneas 322-339 y 118)

Revisor: `egm-zoom-out` (contexto limpio), sobre los informes de las etapas 5-7 (ninguno aplicado aún). Veredicto: el diseño de base es correcto (copiar `pago.reembolsar`; «cobrar y finalizar» = dos ops en orden). Los ~60 hallazgos se reducen a 6 raíces; solo R1 bloquea la migración y R2 se corrige en el mismo pase.

| Raíz | Nivel | Agrupa | Recomendación |
| --- | --- | --- | --- |
| **R1** Reutilizar piezas de 0018/0019 y fijar el orden | **Blocker antes de 0020** | E5 M1, N2; E6 C3, C4, C8; E7 K3, K5, K9, T2, T7 | **Aplicar recortado.** La op abre con `pv_op_bloquear` (0019), valida la fecha con `oc_fecha_hecho` (0018; 0017 acepta `'-infinity'`) y calcula con `pv_cobrado_neto` (0019). Orden: `pedido_id` → `DATOS_INVALIDOS`; pedido → `E_REF`; `valor`/`medio` → `DATOS_INVALIDOS`; `fecha` → `DATOS_INVALIDOS`/`E_FECHA`; estado → `E_ESTADO`; sobrepago → `E_SOBREPAGO`. Deuda: 0017 acepta `'-infinity'`. **Descartar** SQL literal de guardado, lista de columnas e `insert into tipos_op` literal. |
| **R2** Qué comprueba la op y qué devuelve | Major (mismo pase) | E5 N1, N3; E6 C2, C5, C6, C14; E7 K4, K6, K8 | **Aplicar recortado.** Fila `E_ESTADO`: la op exige `recibido`/`confirmado`; sin eso `finalizado`/`devuelto` saldrían `ERROR_INTERNO` por 0011. Salida: `cobrado_neto` ya incluye este cobro. **Descartar K8**: los triggers ya se prueban en `reembolsos.test.mjs` (db e integración); quitar «y los triggers una vez». |
| **R3** «Cobrar y finalizar» contradictorio entre SPEC, PLAN y DECISIONS | Major (bloquea T-M4-05b, no 0020) | E5 M2; E7 B2, K10, K2 (fallo parcial) | **Aplicar recortado.** Nota en RF-PAG-01 remitiendo a D-027; actualizar PLAN 53, 234, 425 y marcar DECISIONS 33, 180, 224 como reemplazadas; en Límites: si el cobro entró y la finalización falló, «Finalizar» queda disponible sin volver a cobrar. **Descartar** reintento conjunto o lote atómico. |
| **R4** Cobro parcial duplicado si se pierde la respuesta | Major (cliente, T-M4-06) | E5 M3; E6 C1; E7 K1, K2 (reintento concurrente) | **Aplicar recortado.** Una frase: la pantalla reutiliza `op_id` e `id` del intento hasta `ok` o `ya_aplicada` (como D-026); prueba barata opcional: mismo `id`, otro `op_id` → `E_DUPLICADO`, una fila. **Descartar** el manejo de errores en pantalla (es de T-M4-06), el límite del reintento concurrente con el mismo `op_id` y C1 (`op_id` va en el sobre). |
| **R5** Alcance del payload y vía única | Nit | E5 N4-N6; E7 T1, T2, T3, T5, K2 (RLS) | **Quitar `pagado_por`** del payload de cobro (en 0001 es «qué socio puso el dinero»; SPEC no lo pide; YAGNI). **Conservar `resumen.ts`** sin nota (0019 ya lo hace). **Aplicar** una frase de vía única por convención (como D-025) y que `ops_extremo_a_extremo` reemplace el `POST /pagos`. **Aplicar** media frase: `adjunto.vincular` con `entidad: 'pago'` cubre el comprobante. |
| **R6** Forma y mantenimiento | Nit (B1 rebajado) | E5 N7, N8; E6 C7-C13, C15; E7 B1, K7, T4, T6, T8, T9 | **B1 rebajado a Nit:** una línea en D-027 con tres alternativas descartadas. **Aplicar:** partir la línea 339 (K7); desactualizaciones (fila 118, cabecera, §3, §4.2, §4.3); `E_SOBREPAGO` y `E_PAGO_INMUTABLE` en la lista de códigos; archivo y resultado de la prueba de concurrencia. **Recortado:** T8 sin esquema Zod; T9 solo gramática. **Descartar** C7, C9-C13 (definidos en otras partes de PLAN). |

## Contradicciones resueltas

1. Orden de validación: el de 0019 (bloqueo primero), no el de 0017.
2. Inlinear o remitir: nombrar las funciones, sin SQL literal.
3. `pagado_por`: se quita; T1 y T2 dejan de aplicar.
4. `resumen.ts`: se conserva sin nota.
5. B1: Nit, la decisión ya está razonada en D-027.
6. `id` siempre desde la PWA y manejo de `E_DUPLICADO`: basta la frase de R4.

## Imprescindible antes de escribir 0020

R1 completa y, de R2, la fila `E_ESTADO` y el significado de `cobrado_neto`. R3 antes de T-M4-05b, R4 antes de T-M4-06; R5 y R6 en el mismo pase de edición.
