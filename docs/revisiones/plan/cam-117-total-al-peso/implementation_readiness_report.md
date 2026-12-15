Status: resolved (2026-12-14; R1-R17 aplicados)

# CAM-117 · Etapa 9: preparación para implementar

Alcance: `docs/spec/PLAN.md:357-374`. Revisores: `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`, con contexto limpio. Análisis estático.

**Veredicto: sin Blockers; no pasa todavía.** 6 Major y 11 Nit consolidados. El diseño coincide con 0001, 0011, 0015, 0017, 0019 y `totales.ts`; no se esperan pruebas existentes rotas salvo la propiedad de `totals.test.ts:55`, ya prevista.

## Major

| Id | Línea | Hallazgo | Corrección |
| --- | --- | --- | --- |
| R1 | 357-362 | No se dan los valores de `search_path`; el de `trg_pv_estado` viene de `0004` (no se ve en 0001) y ninguna prueba lo detectaría. | `public` para `pv_total`, `trg_pv_totales`, `trg_pv_estado`; `public, extensions` para las dos ops; comprobar `pg_proc.proconfig` en la prueba nueva. |
| R2 | 372 | El pedido «finalizado con centavos» no se puede armar: `pago.cobrar` rechaza decimales. | Cobro por SQL directo de 14.249,05, con stock y `entrega_tipo='recoge'`; cargar las migraciones de `op_pedido_venta_posterior.test.mjs` + 0020, fixtures y luego 0021. |
| R3 | 357, 371-374 | Lista de archivos incompleta. | Listar crear/modificar con rutas. |
| R4 | 363 | El `update` citado no lleva `where` (abortaría con `RN-VEN-03` en pedidos cerrados). | `... where estado in ('recibido','confirmado') and total <> round(total)`. |
| R5 | 360 | «Excepción:» parece referirse a `E_TOTAL`. | «Excepción al recálculo», junto a la asignación. |
| R6 | 372 | Viñeta de pruebas demasiado densa. | Un caso y su resultado por línea. |

## Nit

- **R7** Un `cancelado` con centavos se redondea en su siguiente `update` (p. ej. archivarlo) y con un cobro con centavos fallaría con `E_TOTAL`. Incluir `cancelado` en la excepción: sus componentes no cambian.
- **R8** La consulta previa no detecta la condición real: consultar pedidos `recibido`/`confirmado` con `pv_cobrado_neto(id) > round(total)` y `total <> round(total)`. Si devuelve filas, se detiene el despliegue y decide el socio.
- **R9** «Cobros insertados por SQL antes de 0020» → «antes de 0021».
- **R10** Añadir casos: la migración aborta con un cobro 14.249,05; un `cancelado` no se toca.
- **R11** Datos del caso 14.249,50: 1 unidad, `precio_lista` 28.499, `descuento_pct` 50.
- **R12** Propiedad nueva de `totals.test.ts`: total entero = centavos sin redondear divididos con `dividirRedondeado(…, 100n)`; actualizar el comentario de cabecera de `totales.ts`.
- **R13** Decir que `trg_pv_validar` (0015) no se cambia: solo rechaza negativos.
- **R14** «La pantalla no cambia» → «no se modifica el código de la pantalla».
- **R15** «Los cobros son en pesos enteros» → las ops exigen enteros; la tabla no.
- **R16** Elipsis y repeticiones («14.249,05 cobrado en 14.249», «Es el único cambio», «la prueba no probaría nada»).
- **R17** `pagos_sobrepago` sin explicar; «un cobro así» → «lo cobrado neto».
