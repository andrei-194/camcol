# Etapa 5 · Zoom out e inventive catalyst · PLAN.md §4.3, `pago.cobrar` (líneas 322-339 y fila 118)

Tarea: T-M1-21 (CAM-116), D-027. Revisores: `egm-zoom-out` y `egm-inventive-catalyst` (contexto limpio). Sin Blockers. Ambos apoyan el diseño (copiar `pago.reembolsar`, dos ops en orden para «cobrar y finalizar»); los hallazgos son de reutilización, coherencia entre documentos y seguridad del dinero.

## Major

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| M1 | zoom-out | **Reutilizar 0018/0019 en vez de copiar 0017.** `op_pago_reembolsar` (0017, 152-160) hace `(p->>'fecha')::date` sin validar formato: acepta `'epoch'`, `'today'`, `'-infinity'` (este último pasa `> hoy+1` y se guarda). 0018 ya lo corrigió con `oc_fecha_hecho` (solo `AAAA-MM-DD`). 0019 ya tiene `pv_op_bloquear(p)` (`pedido_id` → `for update` → `E_REF`) y `pv_cobrado_neto(pedido)`. Propuesta: el contrato remite a esas tres piezas; formato de fecha inválido → `DATOS_INVALIDOS`, posterior a mañana → `E_FECHA`; anotar como deuda que 0017 sigue aceptando `'-infinity'`. | 327, 329, 334 |
| M2 | ambos | **«Registrar cobro y finalizar»: SPEC, PLAN y DECISIONS se contradicen.** SPEC RF-PAG-01 (143) y DECISIONS 33 piden una sola operación; PLAN 53 dice que el contrato atómico «se define al iniciar T-M4-05/06» y que cobros y estados van por `UPDATE` o RPC; §4.5 (425) propone `UPDATE` directo para estados; DECISIONS 180 dice que los cobros siguen sin op. D-027 y PLAN 339 ya deciden dos ops en orden. Los dos revisores apoyan esa decisión (una atomicidad borraría un cobro real si falla `E_STOCK`/`E_ENVIO`; `cambiar_estado` vuelve a comprobar `E_PAGO`). Propuesta: actualizar RF-PAG-01, PLAN 53 y 425, y marcar DECISIONS 33/180/224 como reemplazadas por D-027; escribir el reintento (cobro aplicado y finalización fallida: reenviar con el mismo `op_id` → `ya_aplicada`, o enviar solo la finalización). No agrupar las dos ops en un lote pensando que da atomicidad (savepoint por op, PLAN 131; `writer.ts` 130 envía una op por llamada). | 53, 339, 425 |
| M3 | catalyst | **Cobro doble tras un timeout.** `writer.ts` 148-150 convierte un timeout de una op solo online en `RequiereConexionError` aunque el servidor la haya aplicado. Si el reintento lleva otro `op_id`, un abono parcial se duplica sin error (`E_SOBREPAGO` solo frena al pasar el total). Propuesta: la PWA manda siempre `id` (UUID v7); un reintento con otro `op_id` y el mismo `id` choca con la PK de `pagos` → `E_DUPLICADO`; escribir «el cliente reutiliza `op_id` e `id` hasta recibir `ok` o `ya_aplicada`»; la pantalla trata `E_DUPLICADO` como «cobro ya registrado»; prueba: mismo `id`, distinto `op_id` → `E_DUPLICADO` y una sola fila. | 324, 339 |

## Nit

| # | Revisor | Hallazgo | Líneas |
| --- | --- | --- | --- |
| N1 | ambos | La razón «la op comprueba antes para dar un código estable» solo es cierta para `pagos_candado` (0011 lanza `'RN-PAG-01: …'`, que no cumple `^[A-Z][A-Z0-9_]*(:|$)` y sale `ERROR_INTERNO`). `pagos_sobrepago` (0017) ya lanza `E_ESTADO` y `E_SOBREPAGO` válidos. Reformular: la op revisa el estado por 0011 y repite el sobrepago porque necesita `cobrado_neto` para la salida. | 336, 339 |
| N2 | ambos | Falta el orden de validación (0017 valida campos antes del bloqueo; 0019 bloquea primero). Las pruebas «uno por código» dependen de él. Fijarlo explícito. | 327 |
| N3 | catalyst | `cobrado_neto` es el previo en 329 y el posterior en la salida (339). Decir «ya con este cobro» o renombrar. | 329, 339 |
| N4 | zoom-out | `resumen.ts`: una op con `admiteOffline: false` nunca entra en la outbox (`writer.ts` 141, 150) y `resumirOp` ya devuelve `op.tipo` por defecto. Quitarlo o decir que es solo por consistencia con 0019. `tiposOp.ts` sí hace falta (sin él, `TIPO_DESCONOCIDO`). | 339 |
| N5 | zoom-out | `pagos.pagado_por` significa «qué socio puso el dinero» (0001, 377); en un cobro lo pone el cliente. Quitarlo del payload o definirlo como «socio que recibió». | 325, 335 |
| N6 | zoom-out | Declarar que la op es la vía única por convención (la RLS deja insertar en `pagos`, como dijo 0019); el caso de `ops_extremo_a_extremo` (94) **reemplaza** el `POST /pagos` directo. | 322, 339 |
| N7 | zoom-out | La concurrencia ya la prueba `tests/integration/reembolsos.test.mjs` (77) por SQL; poner el caso nuevo junto a ese, con la op en las dos conexiones, y nombrar el archivo. | 339 |
| N8 | ambos | Estado desactualizado: §4.2 «estado a 2026-11-20» (97) y §3 «0001 … 0016 existen» (67). Añadir D-027 a la fila 118. | 67, 97, 118 |

## Lo que no es una falsa concesión

- Solo con conexión (D-009) es una frontera del sistema.
- La validación de valor y medio repetida por tercera vez es deuda declarada (D-025); un helper compartido obligaría a tocar 0017.
