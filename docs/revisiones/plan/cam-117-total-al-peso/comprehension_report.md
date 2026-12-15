## What this proposes

La migración `0021_total_al_peso.sql` hace que el total del pedido de venta se guarde redondeado al peso entero, con ,50 alejándose de cero. Lo hace en el trigger de totales y en la validación previa de las dos ops de edición. También corrige los pedidos existentes que no estén cerrados, mientras que los `finalizado` o `devuelto` conservan su total y los documentos emitidos no cambian. En el cliente, `totales.ts` redondea igual, se añaden pruebas de base de datos y de paridad, y se actualizan §4.2 y `TASKS.md` sin cambiar la pantalla.

## How the existing system works, per this document

Los cobros son en pesos enteros, pero `total` podía tener centavos, así que el pedido no se podía pagar completo ni finalizar. Un trigger calcula `total` a partir de subtotal, descuento, impuestos y envío cobrado, y aplica una regla `E_TOTAL` que las ops de edición también validan antes (por lo que se deduce, el total no puede quedar por debajo de lo cobrado). Otro trigger, `pv_candado`, corre antes que el de totales y parece proteger los pedidos cerrados. Las ventas netas y la utilidad se calculan desde los componentes, y la vista previa de «Nuevo pedido» sale de `calcularTotales`.

## Hallazgos

Sin bloqueantes: se pudo parafrasear todo el alcance. El revisor leyó solo las líneas 357-369, así que algunos términos pueden estar definidos en otra parte de `PLAN.md`.

1. **[Major] Pedidos cerrados con centavos** (357, 359, 361, 366). Se dice que un pedido con centavos no se podía finalizar, y luego se protegen pedidos «cerrados con centavos». No se explica cómo se llega a ese estado ni cómo construirlo en la prueba.
2. **[Major] La regla `E_TOTAL` no se enuncia** (359-361). Falta la frase con la condición (total ≥ cobrado neto).
3. **[Major] La justificación de la excepción no se entiende a la primera** (359). No dice qué es `pv_candado` ni qué es «lo que no vería»; alterna `trg_pv_totales` y `pv_totales` sin aclarar función y trigger.
4. **[Major] Instrucción ambigua sobre `paridad.test.ts`** (367). No queda claro si hay que añadir `0003` y `0019` o ya están cargadas.
5. **[Nit] Referencias sin enlace** (357, 361): `RN-VEN-06`, `D-029` y sobre todo «regla 8».
6. **[Nit] Nombres internos sin glosa** (363, 367): `sync_pull`, «op», `dividirRedondeado` (no dice que redondea como `round(numeric)`).
7. **[Nit] Notación abreviada** (366): escribir «14.249,50» en lugar de «,50».

### Notas del agente principal

- Sobre 1: el caso solo existe con datos anteriores (cobros insertados por SQL directo) y hay que construirlo forzando el estado; conviene decirlo.
- Sobre 5 y 6: las referencias y los nombres están definidos en `AGENTS.md`, `SPEC.md` y el resto de `PLAN.md`; no se cambian.
