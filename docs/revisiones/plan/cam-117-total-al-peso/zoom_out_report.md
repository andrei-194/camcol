# CAM-117 · Etapa 5: Zoom Out

Alcance: `docs/spec/PLAN.md:357-369` («Total del pedido al peso», T-M1-22). Revisores con contexto limpio: `egm-zoom-out` y `egm-inventive-catalyst`. Análisis estático; no se ejecutó código.

**Veredicto: no pasa.** 1 Blocker y 3 Nit. El enfoque (redondear en el servidor, con paridad en TS) es correcto y mínimo, pero falta un consumidor de la fórmula sin redondear.

## Blocker

### B1. `trg_pv_estado` compara contra el total sin redondear (ambos revisores)

`supabase/migrations/0001_core.sql:481-489` recalcula al finalizar `subtotal − descuento_valor + impuestos + envio_cobrado`, sin redondear, y ninguna migración posterior reemplaza la función. El plan solo cambia `trg_pv_totales` y las dos ops de edición.

Con el ejemplo del plan: el total guardado es 14.249, se cobra 14.249, la op pasa (`0019:69-72`) y el trigger compara 14.249 < 14.249,05. Lanza un error sin código (`ERROR_INTERNO`) y el pedido sigue sin poder finalizarse cuando el redondeo es hacia abajo.

Verificado en el código por el agente principal.

**Corrección propuesta:**
- `0021` reemplaza también `trg_pv_estado` para comparar con el total redondeado, con `set search_path = public` (`create or replace` pierde el que fijó `0004_hardening.sql`).
- La prueba finaliza el caso ,05 (redondeo hacia abajo). Con ,50 pasa aunque el fallo exista.

## Nit

- **N1. Fórmula copiada en varios sitios** (`0001:419` y `484`, `0015:35`, `0017:109`, `0019:208` y `298`). Una función SQL `pv_total(subtotal, descuento, impuestos, envio)` usada por el trigger de totales, el de estado y las dos ops evita que vuelva a pasar B1. `0015` solo comprueba que no sea negativo.
- **N2. «Con cobros enteros» no lo garantiza el esquema.** `pagos.valor` es `numeric(14,2)` y la escritura directa admite centavos (D-027). Un cobro así haría abortar la corrección de datos con `E_TOTAL`. Comprobar antes de desplegar (`valor <> trunc(valor)`) y anotarlo. Alternativa del catalizador: `check (valor = trunc(valor))`, con más costo (fixtures, datos antiguos).
- **N3. Instrucción inexacta sobre `paridad.test.ts`** (`PLAN.md:367`): `0003` ya está cargada y `create or replace` no exige que la función exista. Basta «añadir `0019` y `0021`».

## Nota (opcional, del catalizador)

El desglose puede diferir del total en menos de 1 peso. Se puede resolver al mostrar o imprimir con una línea «Ajuste al peso» derivada, sin columna ni migración; encaja en la tarea de documentos (CAM-60).

## Sin hallazgos

No hay YAGNI ni optimización prematura. El cambio en TS reutiliza `dividirRedondeado`. Reemplazar las dos ops es necesario: su comprobación previa daría un `E_TOTAL` falso cuando el redondeo sube hasta lo cobrado.
