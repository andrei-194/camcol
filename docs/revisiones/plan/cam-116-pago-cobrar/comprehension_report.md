# Etapa 6 · Prueba de comprensión · PLAN.md §4.3, `pago.cobrar` (líneas 322-339 y 118)

Revisor: `egm-comprehension` (contexto limpio; leyó solo las líneas 118 y 322-339, sin otros archivos). Mide si el fragmento se entiende por sí solo.

**Qué propone**

Propone una nueva operación de servidor, `pago.cobrar`, implementada como función SQL `op_pago_cobrar(p jsonb)` en la migración `0020_op_pago_cobrar.sql`. La operación registra un cobro a un cliente sobre un pedido y solo funciona con conexión, porque la PWA no la encola. Bloquea el pedido, calcula lo cobrado neto (cobros menos reembolsos) e inserta una fila en `pagos` con `direccion = 'cobro'`. Rechaza la operación con un código de error estable en estos casos: datos inválidos, fecha fuera de rango, referencias inexistentes, un estado del pedido distinto de `recibido` o `confirmado`, o un sobrepago. Devuelve el pago creado junto con el neto cobrado y el saldo. También enumera las pruebas y los archivos de cliente que hay que tocar, y deja fuera «cobrar y finalizar» en una sola llamada y el soporte fotográfico.

**Cómo funciona el sistema existente, según este documento**

Hoy los cobros solo se insertan por SQL directo en las pruebas. Ya existe una op hermana, `op_pago_reembolsar`, con validaciones comunes de valor, medio, fecha y `pagado_por`. Hay un registro de operaciones (`tipos_op`), una política de `REVOKE` por defecto definida en la migración 0014 y una tabla `sync_ops` que da idempotencia por `op_id`. Los triggers de las migraciones 0011 y 0017 (entre ellos, al parecer, `pagos_candado` y `pagos_sobrepago`) ya impiden a nivel de base de datos los cobros sobre pedidos finalizados, devueltos o cancelados y los sobrepagos. La op adelanta esas comprobaciones para devolver un código estable. No puedo comprobar si esta paráfrasis del sistema existente es correcta, porque solo leí las líneas 118 y 322-339.

## Hallazgos

| # | Nivel | Hallazgo | Líneas |
| --- | --- | --- | --- |
| C1 | Major | **Idempotencia y `op_id`.** El payload no tiene `op_id`, solo `id?`. No se aclara si `id?` es el `op_id`, el id del pago o ambos; de dónde sale el `op_id` si la op no se encola; por qué `pagos.op_id` queda nulo; ni la tensión entre «no se encola» y apoyarse en `sync_ops`. | 324-325, 339 |
| C2 | Major | **`cobrado_neto` con dos sentidos**: previo al cobro en 329/337 (`cobrado_neto + valor > total`) y posterior en la salida (339). | 329, 337, 339 |
| C3 | Major | **Orden de evaluación de las reglas** no definido; qué código gana si se incumplen varias (cancelado con sobrepago; pedido inexistente con valor inválido). «Código estable» y las pruebas «uno por código» lo exigen. | 331-337 |
| C4 | Major | **Definición por referencia a `op_pago_reembolsar`**: «guardada como en `pago.reembolsar`» no dice cómo se guarda la fecha; falta la validación de `referencia?` y el valor por defecto de `pagado_por`. | 327, 334 |
| C5 | Major | **`pagos_candado` y `pagos_sobrepago` sin definir**; no dice que son triggers ni por qué el de sobrepago frena `cancelado`; la frase entre paréntesis omite el verbo. | 336 |
| C6 | Nit | «Los triggers de 0011 y 0017» no dice cuáles; la prueba «los triggers una vez» depende de saberlo. | 339 |
| C7 | Nit | Se da por sabido qué revoca 0014 y qué lleva una fila de `tipos_op`. | 327 |
| C8 | Nit | Rango de `fecha`: «hasta mañana» ¿en `America/Bogota`?; ¿límite inferior?; ¿por qué mañana? | 334 |
| C9 | Nit | «Socio» no se define aquí. | 325 |
| C10 | Nit | «Borrado» no dice con qué marca se detecta. | 335 |
| C11 | Nit | `DATOS_INVALIDOS` sin prefijo `E_`. | 333-337 |
| C12 | Nit | Unidad de `valor` (COP sin decimales) no se indica. | 324 |
| C13 | Nit | Referencias sin enlace ni resumen (T-M1-21, D-027, RF-PAG-01/05, RN-PAG-01/02, T-M4-05b, §4.2); RN-PAG-01 no se relaciona con ninguna regla. | 322, 339 |
| C14 | Nit | No se muestra la forma de la respuesta `ya_aplicada`. | 339 |
| C15 | Nit | La línea 118 coincide con 322; sin problemas aparte de C13. | 118 |

Nota del orquestador: C7, C9, C10, C11, C12, C13 y C14 se definen en otras partes de PLAN.md (§4.3 «reglas comunes», 0014, glosario, catálogo de códigos en línea 134); son esperables en un fragmento leído aislado.
