# CAM-117 · Etapa 8: Zoom Out intermedio

Alcance: `docs/spec/PLAN.md:357-374`, ya corregido. Revisor: `egm-zoom-out` con contexto limpio. Análisis estático.

**Veredicto: pasa.** 0 Blocker, 0 Major, 3 Nit. Las adiciones (`pv_total`, reemplazos de triggers y ops, excepción de cerrados, despliegue y límites) son proporcionadas; los hallazgos de la etapa 5 quedan atendidos.

## Nit

- **N1. Los `cancelado` entran en la corrección de datos sin necesidad** (363, 367). No se vuelven a cobrar, y si tuvieran un cobro con centavos la migración abortaría sin remedio: `pagos_sobrepago` (`0017:78-81`) no deja editar cobros de un cancelado. Corregir solo `recibido` y `confirmado`, y filtrar la consulta previa por `direccion = 'cobro'`.
- **N2. La prueba del pedido cerrado con centavos puede pasar sin probar nada** (372). Con 0021 aplicada el pedido nace redondeado: hay que crearlo y cerrarlo antes de aplicar 0021.
- **N3. La nota sobre `search_path` está solo en el paso 3** (360-362). `trg_pv_totales` y las dos ops también lo perderían: cada función reemplazada conserva su `set search_path`.
