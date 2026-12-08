# Etapa 7 · Crítica (diseño, estructura, estilo) · PLAN.md §4.3, `pago.cobrar` (líneas 322-339 y 118)

Revisores: `egm-design` y `egm-structural` (estándar `feature-spec-standard`) y `egm-style` (contexto limpio). Resultado: 2 Blocker (estructura), 4+5+6 Major y 9+7+10 Nit, con mucho solapamiento entre sí y con las etapas 5 y 6. Agrupado por raíz.

## Blocker

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| B1 | structural (design M3) | **Faltan alternativas descartadas** (regla de alternativas del estándar). D-027 solo tiene Hallazgo, Decisión, Fuera de alcance y Orden; D-025 sí las trae para las ops del pedido. Candidatas: (a) op genérica `pago.registrar` con `direccion`; (b) cobro dentro de `cambiar_estado` o op atómica `cobrar_y_finalizar`; (c) seguir con INSERT directo bajo RLS. Añadirlas a D-027 con su motivo y remitir desde 322. | 322, 327 |
| B2 | structural (design M1; etapa 5 M2) | **Contradicción con SPEC RF-PAG-01** («en una sola operación», SPEC 143). Enmendar RF-PAG-01 con nota de D-027, o citar «RF-PAG-01 salvo la acción combinada»; además PLAN 53 («el contrato atómico se define al iniciar T-M4-05/06») y 234 («`pago.cobrar` no existe hasta T-M4-06») quedaron viejos. | 53, 234, 322, 339 |

## Major

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| K1 | design M2 (etapa 5 M3) | **Cobro parcial duplicado si se pierde la respuesta**: `writer.ts` trata timeout como `RequiereConexionError`; un reintento con otro `op_id` duplica. Fijar: la PWA genera `id` y `op_id` una vez por intento y los reutiliza; mismo `id` con otro `op_id` → `E_DUPLICADO`; la pantalla refresca ante `E_DUPLICADO`/`E_SOBREPAGO` en reintento; prueba. | 324-325, 339 |
| K2 | design M4, structural M3 | **Límites conocidos ausentes**: fallo parcial de la secuencia de dos ops (qué ve el usuario; «Finalizar» sin volver a cobrar); escritura directa en `pagos` sigue abierta por RLS (vía única por convención); reintento concurrente con el mismo `op_id` espera el `for update` y puede dar `E_SOBREPAGO` o chocar en `sync_ops` en vez de `ya_aplicada`. | 329-339 |
| K3 | structural M1, design N2 (etapa 5 N2, etapa 6 C3) | **Orden de validaciones** sin escribir; 0017 valida campos antes del bloqueo, 0018/0019 bloquean primero. Escribir la secuencia literal y decir cuál patrón se sigue. | 327, 331-337 |
| K4 | structural M4, style M1, design N4 (etapa 5 N1) | **Fila `E_ESTADO`**: el paréntesis sugiere que los triggers rechazan; `pagos_candado` lanza `RN-PAG-01: …` → `ERROR_INTERNO`. Reescribir: la op comprueba antes; los triggers aplican la misma regla por cualquier ruta. «frena» → «rechaza». | 336 |
| K5 | style M2, structural N3, design N3 | **Fila `E_FECHA`** mezcla validación y guardado; formato inválido → `DATOS_INVALIDOS`; sin `fecha` → `now()`; expresión de guardado literal. (Etapa 5 M1: validar con `oc_fecha_hecho` de 0018, que rechaza `'-infinity'`.) | 333-334 |
| K6 | style M3 (etapa 5 N3, etapa 6 C2) | **`cobrado_neto` en la salida**: decir que ya incluye este cobro. | 339 |
| K7 | style M4, structural M2 | **Línea 339 reúne seis o siete temas**: partir en Salida, Fuera de alcance, Límites conocidos y «Cliente y pruebas (T-M1-21)» al estilo de 234 o 299-308. | 339 |
| K8 | style M5 | «los triggers una vez» no es verificable: un caso por SQL directo para `pagos_candado` y `pagos_sobrepago` con su código esperado. | 339 |
| K9 | style M6, structural N2 | Enumerar columnas de `pagos` (`pedido_venta_id = pedido_id`, `valor`, `medio`, `fecha`, `referencia`, `pagado_por`, `motivo` nulo). | 329 |
| K10 | structural M5 | Referencia obsoleta en 234 (`pago.cobrar` llega con T-M1-21); decir si `op_pedido_venta_posterior.test.mjs` pasa a usar la op como fixture. | 234 |

## Nit

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| T1 | design N1 (etapa 5 N5) | `pagado_por` en un cobro: definir «socio que recibió el dinero» o quitarlo. | 325, 335 |
| T2 | design N5 | `pagado_por` vacío: `""` como ausente (`nullif`, como 0018). | 325, 335 |
| T3 | design N6 | Soporte fotográfico: `adjunto.vincular` con `entidad: 'pago'` ya sirve; solo queda fuera `soporte_path`. | 339 |
| T4 | design N7, structural N7 | Añadir `E_SOBREPAGO` y `E_PAGO_INMUTABLE` a la lista de códigos. | 135 |
| T5 | design N8 (etapa 5 N4) | `resumirOp` nunca se usa para una op solo online; anotar que es por consistencia. `pago.reembolsar` tampoco está en `tiposOp.ts`: pendiente para T-M4-08. | 339 |
| T6 | design N9, structural N5/N6 (etapa 5 N8) | Desactualizaciones: fila 118 sin D-027; §3 (67) «0001 … 0016»; §4.2 (97) fecha de corte; §4.3 (124) «T-M1-04..07»; cabecera (3) versión 1.2. | 3, 67, 97, 118, 124 |
| T7 | structural N1, style N7 | Firma: `search_path` explícito y la sentencia `insert into tipos_op` literal. | 327 |
| T8 | structural N4, style N10 | Cliente y pruebas: esquema Zod, etiqueta de `resumirOp`, migraciones que carga la prueba, nombre del archivo de integración, resultado esperado de la concurrencia («un solo `E_SOBREPAGO`»), «un caso válido» en vez de «caso feliz»; «pasar la fila 0020 a Hecha». | 339 |
| T9 | style N1-N6, N8, N9 | Redacción: «A implementar» → «Pendiente»/«Por implementar»; «la PWA no **la** encola»; «cobro de un pedido de venta»; quitar «Hasta ahora…»; «RN-PAG-01, RN-PAG-02»; «el payload es el de `pago.reembolsar` sin `motivo`»; fila `DATOS_INVALIDOS` con `pedido_id` presente y uuid; «red de seguridad» → «aplican las mismas reglas por cualquier ruta». | 118, 322, 327, 333, 339 |
