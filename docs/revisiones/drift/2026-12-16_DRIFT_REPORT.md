# Informe de drift · `docs/spec/` contra el código · 2026-12-16

Base: `release/h3-operacion` en `85aae09` (PR #33). Revisión estática, hecha en la sesión principal (sin revisores en contexto limpio). No se ejecutaron pruebas para este informe. Solo se listan diferencias. Lo que falta porque su tarea sigue `[ ]` va al final de cada documento como «pendiente por plan».

Claves: **A** = requisito de una tarea marcada hecha que el código no cumple · **B** = documentos que se contradicen o quedaron viejos.

## SPEC.md

### A · Requisitos sin implementar en la interfaz

- **A1 · RF-CAT-01** (T-M3-04, hecha). El formulario de artículo no tiene **proveedor habitual** ni **tasa de impuesto** (`application/catalogo/catalogoApi.ts`, `DatosArticulo`). Los productos solo se crean: no se editan ni se borran. Los artículos no se borran (solo se marcan inactivos). `v_necesidades_compra` agrupa por `articulos.proveedor_id`, que la app no puede fijar: afecta a CAM-63.
- **A2 · RF-COM-05** (T-M5-01 y T-M5-02, hechas). Ni «Nueva compra» ni «Pagar» permiten indicar **qué socio puso el dinero** (`pagado_por`); el servidor y `tiposOp.ts` sí lo aceptan. El pago posterior tampoco permite adjuntar **foto de soporte**.
- **A3 · RF-COM-01** (T-M5-01, hecha). «Nueva compra» no tiene **notas** ni la **unidad y cantidad de origen** (opcionales).
- **A4 · RF-PAG-03** (T-M5-05, hecha). «Nuevo gasto» no permite **vincular** el gasto a un pedido ni a una compra; el servidor sí lo acepta.

### B · Texto viejo o contradictorio

- **B1.** La cabecera dice que `0001_core.sql` «aún implementa el flujo anterior»; T-M1-00 está hecha. La cita «24 pruebas» también es vieja.
- **B2 · RF-SYN-01** dice que los cobros y los cambios de estado van «por `UPDATE` o RPC». Van por ops de `aplicar_ops` (0019, 0020), como dice `PLAN.md` §2.
- **B3 · §10.3** no lista `pedido_venta.cambiar_estado`, `pedido_venta.editar_items`, `pedido_venta.editar_envio` ni `pago.cobrar`, que existen en `tiposOp.ts`.
- **B4 · §6** no menciona `adjuntos`, `configuracion`, `tipos_op` ni la vista `v_por_reembolsar`.

### Pendiente por plan

RF-COM-01 modalidad `apertura` en la interfaz (CAM-118) · RF-COM-06, E7 (CAM-63) · RF-COM-07 (CAM-64) · RF-INV-02 (CAM-67) · RF-INV-03 (CAM-68) · RF-INV-04 (CAM-69) · RF-PAG-04..06 en la interfaz (CAM-98) · RF-DOC-01..06 (CAM-60) · RF-DSH-01..05, E10, E15 del dashboard: `ui/Home.tsx` pasa `datos={null}` (CAM-70..73) · RF-OPS-04, RNF-REL-01/02 (CAM-75, 76) · RNF-SEC-05..07 (CAM-78) · RNF-PERF-01 (CAM-79).

## PLAN.md

### B · Texto viejo o contradictorio

- **B5 · §2, principio 5.** «`application/` depende de interfaces que implementa `infra/`». En la práctica importa `infra/` directamente (p. ej. `application/inventario/stock.ts`, `application/compras/`, `application/catalogo/contexto.tsx`). Solo algunas API se inyectan.
- **B6 · §1, stack.** `dexie-react-hooks` / `useLiveQuery` no se usa (se usa `liveQuery` de Dexie a mano). Recharts no está: el tablero dibuja SVG propio. `@react-pdf/renderer` y Sentry aún no están (CAM-60, CAM-77).
- **B7 · §3, árbol.** Fechado 2026-11-18: dice que faltan `infra/sync`, E2E y las llamadas a `aplicar_ops`, y que hay migraciones `0001…0020` (hay `0021`). Lista `domain/money`, `units` y `ordenEstados`, que no existen, y `tests/e2e/`, que está en `apps/web/e2e/`.
- **B8 · §5.3.** La ruta es `ui/pendientes/`, no `ui/screens/Pendientes`.
- **B9 · §5.1.** La lista «se leen online» omite el historial de estados (`eventos_estado`, `infra/supabase/historial.ts`).
- **B10 · §10.** La tabla de integración lista 4 suites; hay 7.

### Pendiente por plan

`_redirects` y `_headers` (§6, CAM-78 y CAM-82; sin `_redirects` las rutas directas pueden fallar en el hosting) · `ui/pdf/` (§7) · `db-push.yml`, `backup.yml`, `keepalive.yml`, `restore-check.sh` (§11, §12) · Lighthouse CI (§10) · checklist de §14 sin marcar.

## TASKS.md

### B · Texto viejo o contradictorio

- **B11.** T-M3-02 (CAM-51) y T-M5-02 (CAM-62) dicen «Pendiente de EGM y de verificar en el teléfono». Los informes EGM existen y el socio dio por buenas las pruebas en el móvil el 2026-12-16.
- **B12.** T-M2-00 (CAM-84) dice «Bloquea el resto de H2», y el resto de H2 está hecho.
- **B13.** «Orden y dependencias» cita un bloque `M5.5` que no existe.
- **B14.** T-M4-02 cita `[E10]` (descuento y margen del dashboard) como cerrado al crear el pedido.

## Sugerencia de resolución

- **B1 a B14:** corregir los documentos en la release antes de marcar listo el PR #33.
- **A1 a A4:** decisión de los socios. Con el alcance congelado (D-031), la opción corta es anotarlos en `DECISIONS.md` como brechas aceptadas y crear sus tareas en v1.1. Conviene mirar antes A2 (`pagado_por`): si los socios necesitan saber quién puso el dinero desde el primer día, es parte de «cuadrar» y entraría en el MVP.
