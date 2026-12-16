# PLAN — Arquitectura técnica del MVP de Camino Col

> Versión 1.4 · 2026-12-16 · Implementa `SPEC.md`. Orden de construcción en `TASKS.md`. Historial: 1.0 (2026-11-17) plan inicial; 1.1 lo alinea con lo construido (H1 cerrado; H2 en curso) y con D-009 a D-018; 1.2 (2026-11-20); 1.3 añade los contratos de 0018 a 0020 (D-025 a D-027); 1.4 lo alinea con el código tras el informe de drift del 2026-12-16.
> **Regla para el agente:** donde este plan dice "verificar", consulta la documentación vigente de la librería (§13) antes de escribir código; no confíes en memoria para APIs ni versiones. Los límites del plan gratuito de Supabase y las políticas de hosting cambian: verifícalos al inicio del proyecto.
> **D-009 (ya aplicado en el cuerpo):** solo se encolan offline `orden_compra.registrar`, `orden_compra.recibir`, `orden_compra.pagar`, `tercero.crear` (proveedor), `gasto.registrar` y `adjunto.vincular`; `pedido_venta.crear` es solo online. Sin estado `bloqueada`, sin Realtime, sin stock estimado, `sync_pull` con un solo cursor, y Pendientes sin editar ni importar.

---

## 1. Stack

| Capa | Elección | Por qué |
|---|---|---|
| Cliente | **Vite + React + TypeScript (strict)** SPA | App privada tras login: no necesita SSR; build estático simple y PWA robusta |
| Estilos | Tailwind CSS | Rapidez, mobile-first |
| PWA | `vite-plugin-pwa` (Workbox), `registerType: 'prompt'` | Aviso de actualización controlado (RF-OPS-03) |
| Datos locales | **Dexie** (IndexedDB), con `liveQuery` en hooks propios | La UI siempre lee del caché local; funciona offline |
| Backend | **Supabase** (Postgres, Auth, Storage) plan gratuito; sin Realtime (D-009) | Costo ≈ $0, Postgres estándar (portable) |
| Cliente Supabase | `@supabase/supabase-js` v2 | |
| Validación | **Zod** (payloads de ops, formularios) | Un esquema compartido cliente/pruebas |
| Enrutado | React Router | |
| PDFs | `@react-pdf/renderer` con **import dinámico** (pendiente, T-M4-07) | Maquetación declarativa; carga diferida |
| Gráficos | SVG propio (`ui/tablero/`) | Sin dependencia; poco peso |
| Pruebas | Vitest, Testing Library, `fake-indexeddb`, **PGlite** (DB rápida), Supabase CLI local (integración), Playwright (e2e, incl. offline y WebKit), fast-check (propiedades) | |
| Hosting | **Cloudflare Pages** (build estático) | Gratis; verificar términos de uso comercial vigentes |
| CI/CD | GitHub Actions | |
| Errores | Pendiente (T-M8-03): registro local en anillo + Sentry (opcional, con scrub de PII) | |

Versiones: las fijadas en `apps/web/package.json` y su lockfile (p. ej. Vite 8, `vite-plugin-pwa` 2.0, Dexie 4). Al actualizar, verificar la documentación (§13).

## 2. Arquitectura

```
┌────────────────────────── Celular (PWA instalada) ──────────────────────────┐
│ ui/            Pantallas React (lee SOLO de Dexie vía useLiveQuery)          │
│ application/   Casos de uso (registrarCompra, crearPedido…) y puertos        │
│ domain/        TS puro: precios, totales, estados                            │
│ infra/db/      Dexie: tablas espejo + outbox + adjuntos + kv + sync_meta     │
│ infra/supabase/ Cliente Supabase: aplicar_ops, sync_pull, storage            │
│ infra/auth/    Servicio de sesión (implementa el puerto de domain/auth)      │
│ infra/sync/    Escritor (intenta remoto → outbox) · Puller · Pendientes      │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ HTTPS (solo cuando hay red)
┌───────────────────────────────▼──────────────────────────────────────────────┐
│ Supabase: Postgres = fuente de verdad (reglas en triggers/funciones)         │
│   RPC: aplicar_ops(jsonb) · sync_pull(desde) · emitir_documento · …          │
│   RLS "solo miembros" · Storage privado                                      │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Principios**
1. **El servidor decide.** Postgres valida y calcula (totales, stock, costos, consecutivos). El cliente solo propone y muestra vistas previas.
2. **La UI lee del caché local** (stale-while-revalidate): lee de Dexie sin necesitar red; el puller lo refresca.
3. **Una sola ruta de escritura para lo que admite offline** (`aplicar_ops`, online u offline: mismo código, misma idempotencia). Los cobros y los cambios de estado son **solo online** y también van por ops de `aplicar_ops` (§4.3; 0019 y 0020); la edición de maestros es solo online, por `UPDATE` o RPC, con los triggers como autoridad (§4.5). «Registrar cobro y finalizar» son dos ops en orden, sin atomicidad entre ellas (D-027).
4. **Dominio puro y probado** en `domain/`, sin dependencias de React, Dexie ni Supabase.
5. **Red inyectable:** lo que sale a la red (API de catálogo y terceros, escritor, puller, sesión) se inyecta, así se prueba sin red. `application/` lee Dexie (`infra/db`) directamente; las pruebas usan `fake-indexeddb`.

## 3. Estructura del repositorio

Estado a 2026-12-16. «Pendiente (T-…)» marca lo que aún no existe y la tarea que lo crea.

```
/
├─ CLAUDE.md · AGENTS.md
├─ docs/spec/{SPEC,PLAN,TASKS}.md
├─ supabase/
│  ├─ config.toml · catalogo_inicial.sql
│  └─ migrations/0001 … 0022
├─ scripts/                test-db · test-integration · test-e2e · socios · cargar-catalogo
│                          backup.sh · restore-check.sh · keepalive.sh: pendientes (T-M8)
├─ tests/
│  ├─ db/                  PGlite, un archivo por área, descubiertos solos
│  └─ integration/         Supabase local (RLS por JWT, concurrencia, RPC); `entorno.mjs` es el arnés común
├─ apps/web/
│  ├─ e2e/                 Playwright
│  └─ src/
│     ├─ domain/           auth · pricing · totals · pedidoEstados
│     ├─ application/      auth · catalogo · compras · gastos · inventario · sync · terceros · ventas
│     ├─ infra/            auth · db · supabase · sync (writer, puller, outbox, pendientes, adjuntos)
│     ├─ pwa/              config · almacenamiento · AvisoActualizacion
│     ├─ ui/               pantallas, componentes y marco; `pdf/` pendiente (T-M4-07)
│     ├─ lib/              formato · imagen · uuid
│     └─ test/             utilidades de prueba
└─ .github/workflows/      ci.yml; db-push; backup · keepalive pendientes (T-M8)
```

## 4. Base de datos

### 4.1 Estado de la migración 0001
Entregada y probada (24 pruebas). **No editarla** una vez aplicada a un proyecto real; todo cambio va en migraciones nuevas. Antes de su primer `db push` solo se admiten correcciones con nota en `docs/DECISIONS.md`.

### 4.2 Migraciones (estado a 2026-12-08)
Todas solo hacia adelante. Los nombres de los CHECK de 0001 son anónimos.

| Migración | Contenido | Estado |
|---|---|---|
| `0001_core` | Esquema núcleo, triggers de negocio, vistas, `emitir_documento`, `resumen_periodo`, `precio_para` | Hecha |
| `0002_sync` | `updated_at` + `set_updated_at` y `touch_padre` (el padre se actualiza cuando cambia un hijo); `terceros.productos_ofrecidos`; tablas `adjuntos` y `configuracion` (clave `negocio`); `ping()`, `uso_bd()`; `detectar_duplicados_tercero`; índices para el pull y los duplicados | Hecha |
| `0003_aplicar_ops` | Núcleo de `aplicar_ops`, `sync_ops`, `tipos_op` (§4.3) | Hecha |
| `0004_hardening` | `pg_trgm` en `extensions`; `search_path` fijo; `REVOKE` a `anon`; bucket privado `soportes` y sus políticas; **ninguna tabla en `supabase_realtime`** (D-009) | Hecha |
| `0005_sync_pull` | `sync_pull(desde)` (§4.4) | Hecha |
| `0006_fix_touch_padre` | Corrige `touch_padre` al finalizar un pedido (CAM-86) | Hecha |
| `0007` a `0010` | Ops `tercero.crear`, `orden_compra.registrar`, `gasto.registrar` + `adjunto.vincular`, `pedido_venta.crear` | Hechas |
| `0011_candado_finalizados` | Candado de pedidos finalizados (H-02) | Hecha |
| `0012_compra_apertura` | Modalidad `apertura` (H-01, D-014) | Hecha |
| `0013_cerrar_escritura_directa` | Triggers contra la escritura que se salta `aplicar_ops` (H-03) | Hecha |
| `0014_funciones_sin_anon` | `anon` no ejecuta ninguna función, ni las futuras (H-15) | Hecha |
| `0015_validaciones_pedido` | Validaciones del servidor (H-05, H-07, H-08) | Hecha |
| `0016_movimientos_solo_internos` | Insert directo de movimientos solo `ajuste` y `merma` (H-16) | Hecha |
| `0017_reembolsos` | Reembolsos y control de sobrepago (T-M1-18, CAM-97) | Hecha |
| `0018_ops_orden_compra` | Ops `orden_compra.recibir`, `orden_compra.pagar` y `orden_compra.cancelar` (T-M1-19, CAM-112) | Hecha |
| `0019_ops_pedido_venta` | Ops `pedido_venta.cambiar_estado`, `pedido_venta.editar_items` y `pedido_venta.editar_envio` (T-M1-20, CAM-115) | Hecha |
| `0020_op_pago_cobrar` | Op `pago.cobrar` (T-M1-21, CAM-116, D-027) | Hecha |
| `0021_total_al_peso` | El total del pedido de venta se redondea al peso (T-M1-22, CAM-117, D-029) | Hecha |
| `0022_grant_por_reembolsar` | `grant select` explícito en `v_por_reembolsar` para `authenticated` (CAM-82) | Hecha |

Endurecimiento vigente (0004 y 0014): `set search_path` fijo en todas las funciones (`detectar_duplicados_tercero` usa `public, extensions` porque `pg_trgm` vive en `extensions`); ninguna función ejecutable por `anon`, sin excepciones; `REVOKE` de tablas a `anon`.

### 4.3 Contrato `aplicar_ops(ops jsonb) → jsonb`

**Implementado en `0003_aplicar_ops.sql` (T-M1-03, CAM-33).** Esta es la forma vigente del núcleo; cada payload de más abajo indica su migración y su tarea.

**Entrada:** `[{ op_id, tipo, datos }]` (se procesan **en orden** del arreglo). `datos` es un objeto: el payload del tipo (en las ops que traen `resolucion`, va dentro de `datos`).

**Salida:** `{ detener_cola, resultados: [{ op_id, status, resultado?, error?: {codigo, mensaje} }] }` con `status ∈ {ok, ya_aplicada, revision, error}`. **Sin `bloqueada`** (D-009). `detener_cola` es `true` si alguna op quedó en `revision` o `error`: el cliente deja de enviar su cola hasta que el usuario resuelva. `ya_aplicada` cuenta como éxito.

Reglas del servidor:
- Cada op corre en un **sub-bloque con `EXCEPTION`** (savepoint): si falla, se deshace solo ella y **las demás del lote se aplican**. Éxito → fila en `sync_ops(op_id, tipo, estado='ok', resultado, aplicado_en)`. Si `op_id` ya existe → `ya_aplicada` con el resultado guardado (incluso repetido en el mismo lote).
- `revision` y `error` **no** registran la op: se puede reenviar.
- Solo miembros (`es_miembro()`); si no, cada op devuelve `NO_AUTORIZADO`.
- **Registro de tipos:** tabla `tipos_op(tipo, funcion)`. Cada tarea añade su tipo con un `INSERT` en su migración y una función `f(datos jsonb) returns jsonb` en `public`, sin tocar el núcleo. La función devuelve el resultado (p. ej. ids); devuelve un objeto con `"_revision": true` para pedir revisión (la clave se quita de la salida); rechaza con `RAISE EXCEPTION 'CODIGO: mensaje'` (CODIGO en mayúsculas y guion bajo, se devuelve tal cual).
- Códigos del núcleo: `TIPO_DESCONOCIDO`, `DATOS_INVALIDOS` (op mal formada, o errores de tipo/not null/check/FK de Postgres, clases 22 y 23), `NO_AUTORIZADO` (también RLS, 42501), `E_DUPLICADO` (unicidad inesperada), `ERROR_INTERNO`. Los manejadores añaden los suyos: `E_ESTADO`, `E_STOCK`, `E_PAGO`, `E_ENVIO`, `E_TOTAL`, `E_REF`, `E_FECHA`, `E_SOBREPAGO`, `E_PAGO_INMUTABLE`, etc. Una entrada que no sea arreglo lanza `DATOS_INVALIDOS` (error de la llamada completa).
- `fecha` de negocio del cliente se acepta si ≤ `now() + 1 day`; si no → `E_FECHA` (lo valida cada manejador).
- Corre como **SECURITY INVOKER** (RLS aplica), `search_path = public`.

**Payloads**

`tercero.crear`
```json
{ "id":"uuid", "nombre":"…", "es_cliente":false, "es_proveedor":true,
  "telefono":"…", "tipo_documento":null, "numero_documento":null, "email":null,
  "direccion":null, "municipio":"…", "vereda":"…", "latitud":4.39, "longitud":-76.07,
  "productos_ofrecidos":"café, panela", "notas":null,
  "consentimiento_datos":true, "consentimiento_en":"2026-11-17T10:00:00-05:00" }
```
Dedupe: teléfono normalizado (solo dígitos, sin `57` inicial), documento exacto, o nombre muy similar (`pg_trgm` si está disponible; si no, comparación normalizada). Si hay candidatos y no hay `resolucion` → `revision` con `candidatos:[{id,nombre,telefono,municipio}]`. `resolucion`: `{"tipo":"usar_existente","tercero_id":"…"}` o `{"tipo":"crear_igual"}`.

**Implementado en `0007_op_tercero.sql` (T-M1-04, CAM-34).** `resolucion` va dentro de `datos`; `id` es opcional (el servidor lo genera).
- **Salida:** `{id}` (creado), `{id, existente:true}` (`usar_existente`) o, en revisión, `resultado.candidatos:[{id,nombre,telefono,municipio,motivo}]` (`motivo`: `telefono`, `documento` o `nombre`; el umbral de similitud de nombre está en la migración).
- **Validaciones:** nombre no vacío, al menos un rol, teléfono (si viene) de 7 a 15 dígitos sin letras → `DATOS_INVALIDOS`; cliente sin `consentimiento_datos` → `E_CONSENTIMIENTO` (RF-TER-05; sin `consentimiento_en` se usa la hora del servidor); `usar_existente` con tercero inexistente o borrado → `E_REF`; resolución de otro tipo → `DATOS_INVALIDOS`.
- **`usar_existente`** suma al existente el rol que pedía el payload (cliente/proveedor) y no cambia nada más. Un documento repetido con `crear_igual` choca con el índice único → `E_DUPLICADO`.
- **Reutilizable:** `crear_tercero_desde_payload(jsonb)` es la misma lógica para `cliente_nuevo` y `proveedor_nuevo` (T-M1-05/06); allí un `_revision` detiene la op completa.

`pedido_venta.crear`
```json
{ "pedido": { "id","cliente_id","origen","referencia_origen","fecha","entrega_tipo",
              "direccion_entrega","municipio_entrega","envio_cobrado","envio_costo",
              "descuento_valor","fecha_entrega_estimada","notas" },
  "cliente_nuevo": { …payload tercero.crear… } | null,
  "items": [ { "id","articulo_id","cantidad","precio_lista","descuento_pct","precio_unitario" } ] }
```
Servidor: crea PV en `recibido`; fija `tasa_impuesto` desde el artículo (autoridad del servidor) y calcula los precios con `precio_para` (el precio que envíe el cliente se ignora; ver el detalle de 0010 abajo); **advertencias** (no error): `PRECIO_CAMBIO` (el cliente envió un precio distinto del vigente), `STOCK` (requerido > disponible_para_prometer). `stock_visto_en` no se acepta.

**Implementado en `0010_op_pedido_venta.sql` (T-M1-05, CAM-35).** Solo con conexión (D-009): el servidor no lo distingue, la PWA no lo encola. Todo `id` es opcional (el servidor lo genera). Reglas:
- `pedido.cliente_id` **o** `cliente_nuevo` (uno solo; ninguno o ambos → `DATOS_INVALIDOS`). `cliente_nuevo` usa `crear_tercero_desde_payload` (0007) forzando `es_cliente`; sin `consentimiento_datos` → `E_CONSENTIMIENTO`; con candidatos y sin `resolucion` la op devuelve `revision` (`resultado.candidatos`) y **no escribe nada**; con `resolucion` (dentro de `cliente_nuevo`) continúa. Cliente inexistente → `E_REF`; un tercero sin rol cliente → `DATOS_INVALIDOS`.
- `pedido`: `origen` (`web`/`whatsapp`/`manual`, por defecto `manual`), `entrega_tipo` (por defecto `transportadora`) y otros valores → `DATOS_INVALIDOS`. `fecha` hasta mañana (`E_FECHA`; por defecto ahora). `envio_cobrado`, `envio_costo`, `descuento_valor` ≥ 0; el descuento global no puede superar el subtotal. `subtotal`, `impuestos` y `total` que envíe el cliente se ignoran: los calculan los triggers.
- `items` no vacío; `cantidad > 0`, `descuento_pct` entre 0 y 100, artículo existente (`E_REF`). **Precios del servidor:** `precio_lista = precio_para(artículo, cliente, cantidad)` (lista del cliente con respaldo en la pública; escalón por cantidad, «Llévate 2», D-007); `precio_unitario = round(precio_lista·(1−descuento_pct/100), 2)`; sin precio en ninguna lista → `E_PRECIO`. `tasa_impuesto` sale del artículo (lo del cliente se ignora).
- **Advertencias** (no error), en `resultado.advertencias`: `{codigo:'PRECIO_CAMBIO', item, articulo_id, campo:'precio_lista'|'precio_unitario', precio_enviado, precio_actual}` cuando el cliente envió un precio distinto (> $0,01) del que calculó el servidor (se guarda el del servidor); `{codigo:'STOCK', item, articulo_id, requerido, disponible}` cuando la suma pedida del artículo supera `v_stock.disponible_para_prometer` ([E5]: el pedido se acepta igual).
- Atomicidad: cualquier fallo deshace cliente nuevo, pedido e ítems. Idempotencia por `op_id` (`ya_aplicada`, sin duplicar cliente). No reserva ni mueve stock (RF-VEN-08).
- Salida: `{pedido_id, cliente_id, estado:'recibido', subtotal, impuestos, total, item_ids, advertencias}`. Como en 0008/0009, `pedidos_venta.op_id` queda nulo.

**Operaciones posteriores del pedido de venta (T-M1-20, CAM-115, `0019_ops_pedido_venta.sql`; D-025).** `pedido_venta.crear` crea el pedido en `recibido`. Lo que pasa después (cambiar de estado, editar los ítems, editar el envío) tiene una op cada uno, para no escribir directo en las tablas (regla 4 de `AGENTS.md`). Son las funciones `op_pedido_venta_cambiar_estado`, `op_pedido_venta_editar_items` y `op_pedido_venta_editar_envio`, cada una con su fila en `tipos_op`, `SECURITY INVOKER` y `search_path = public, extensions` (como 0010). No necesitan `grant` (default privileges de 0014). Todas requieren conexión (D-009). **Alcance:** la op es la vía única de la PWA por convención; la RLS todavía deja escribir directo a un miembro (`escritura_directa.test.mjs`), y 0019 no lo cambia. Las alternativas descartadas (una sola `pedido_venta.actualizar`, ops por ítem) y los valores por defecto a revisar están en D-025.

Reglas comunes a las tres, con el mismo patrón de 0018:
- **Bloqueo.** Cada función empieza con `select … from pedidos_venta where id = … and deleted_at is null for update`; lo que lee después (ítems, pagos, stock) lo lee ya bloqueado.
- **Orden de las validaciones.** `pedido_id` ausente o que no es uuid (`DATOS_INVALIDOS`) → el pedido existe y no está borrado (`E_REF`) → las reglas propias de la op, en el orden de su ficha. Los triggers (`trg_pv_estado`, `trg_pv_validar`, `pv_candado`, `pv_totales`, `trg_pvi_guard`) siguen activos como **red de seguridad**; la op valida antes porque sus mensajes no llevan un código válido para `aplicar_ops` y saldrían como `ERROR_INTERNO`.
- **Idempotencia** por `op_id` (`aplicar_ops`); el reintento devuelve `ya_aplicada` con el resultado guardado en `sync_ops`. `pedidos_venta.op_id` queda nulo, como en 0008-0010. **Límite conocido:** un reintento concurrente de `cambiar_estado` con el mismo `op_id` espera el bloqueo y puede dar `E_ESTADO` en vez de `ya_aplicada`; la PWA lo trata como éxito si el pedido ya está en el estado pedido.
- **Totales, reserva y stock.** Los calculan los triggers de 0001 (`pvi_recalc`, `pv_totales`; `v_stock.comprometido` sale de los ítems de los pedidos `confirmado`, así que editar ítems de un `confirmado` ajusta la reserva sin intervención de la op). Si el cliente manda `subtotal`, `impuestos` o `total`, se ignoran. El subtotal es `Σ round(cantidad·precio_unitario, 2)` y `total = round(subtotal − descuento_valor + impuestos + envio_cobrado)` al peso (desde 0021, RN-VEN-06).
- **Códigos.** `E_ENVIO` y `E_TOTAL` se añaden a los del núcleo de §4.3 (junto a `E_ESTADO`, `E_STOCK`, `E_PAGO`, `E_REF`). `E_REF` cubre pedido, artículo e ítem inexistentes o ajenos.

`pedido_venta.cambiar_estado` (requiere conexión)
```json
{ "pedido_id": "uuid",
  "estado": "confirmado | finalizado | cancelado | devuelto",
  "motivo?": "texto" }
```
- **Transiciones** (`pv_transicion_valida`, 0001): `recibido→confirmado`, `recibido→cancelado`, `confirmado→finalizado`, `confirmado→cancelado`, `finalizado→devuelto`. No existe ninguna otra.
- `estado` fuera de la lista del JSON (incluidos `recibido` y vacío) → `DATOS_INVALIDOS`. Una transición que no está en la tabla, o repetir el estado actual → `E_ESTADO`.
- **`motivo`** es obligatorio y no puede quedar vacío tras `btrim` en `cancelado` y `devuelto` (`DATOS_INVALIDOS`). En los demás destinos la op no lo escribe. En `cancelado` y `devuelto` se guarda en `motivo_estado`; `trg_pv_estado` lo copia a `eventos_estado` (RF-VEN-07) y lo deja en nulo.
- `confirmado`: exige al menos un ítem (`DATOS_INVALIDOS`, RN-VEN-01). No falla por falta de stock; el aviso lo da la pantalla.
- `finalizado`: la op comprueba, en este orden, `E_ENVIO` (`entrega_tipo = 'transportadora'` con `envio_costo ≤ 0`), `E_PAGO` (`Σ pagos` con `direccion = 'cobro'` menor que el total) y `E_STOCK` (por artículo, `Σ movimientos_inventario.cantidad` menor que `Σ items.cantidad`; es stock físico, no `disponible_para_prometer`). El trigger repite las tres y además el límite del descuento y del total (0015); la op no las duplica. La transición fija `costo_unitario` en los ítems y `finalizado_en`. En `recibido` y `confirmado` no hay reembolsos (RN-PAG-03), así que cobrado y cobrado neto coinciden.
- `cancelado` (solo desde `recibido` o `confirmado`): libera la reserva; no mueve stock.
- `devuelto` (solo desde `finalizado`): repone stock con el `costo_unitario` de los ítems, el de la finalización.
- **Con cobros**, `cancelado` y `devuelto` **sí cambian el estado** y el pedido queda con reembolso pendiente (`v_por_reembolsar`; RN-VEN-02, RN-PAG-06); el dinero no se devuelve solo, se devuelve con `pago.reembolsar`.
- Salida: `{pedido_id, estado, total}`, con el total posterior a la transición.

`pedido_venta.editar_items` (requiere conexión)
```json
{ "pedido_id": "uuid",
  "items": [ { "id?": "uuid", "articulo_id": "uuid", "cantidad": 1, "descuento_pct?": 0, "precio_unitario?": 0 } ],
  "descuento_valor?": 0 }
```
- Estado `recibido` o `confirmado`; cualquier otro, `E_ESTADO` (RF-VEN-10; `trg_pvi_guard`). Cuándo es válido el estado se evalúa antes que los campos.
- **Reemplaza la lista completa.** Un ítem de la lista con `id` de este pedido se actualiza; sin `id`, o con un `id` que no existe en ningún pedido, se crea (con ese `id`, como en `crear`); los ítems del pedido que no vuelven se borran (borrado físico). El `id` de un ítem de **otro** pedido da `E_REF`; un `id` repetido en la lista o un `articulo_id` repetido dan `DATOS_INVALIDOS`.
- Números: `cantidad` se redondea a 3 decimales y `descuento_pct` a 2 (lo que guardan las columnas) antes de calcular; `NaN` en cualquier campo numérico (`cantidad`, `descuento_pct`, `descuento_valor`, `envio_*`) da `DATOS_INVALIDOS`.
- `items` no vacío (`DATOS_INVALIDOS`; un `confirmado` no puede quedar sin ítems, RN-VEN-01); `cantidad > 0`; `descuento_pct` entre 0 y 100, por defecto 0; artículo existente y no borrado (`E_REF`).
- **Precios.** Un ítem con `id` de este pedido que mantiene `articulo_id` y `cantidad` conserva `precio_lista` y `tasa_impuesto`; uno nuevo, o que cambia de artículo o de cantidad, usa `precio_para(artículo, cliente, cantidad)` y la tasa del artículo, y sin precio en ninguna lista da `E_PRECIO`. En todos, `precio_unitario = round(precio_lista·(1−descuento_pct/100), 2)`. El `precio_unitario` que mande el cliente solo sirve para la advertencia `PRECIO_CAMBIO`.
- **Descuento y totales, sobre el resultado final.** La op calcula antes de escribir los ítems resultantes y valida: el `descuento_valor` efectivo (el enviado o, si falta, el guardado) no supera el subtotal resultante (`DATOS_INVALIDOS`, RF-VEN-03), y el total resultante no queda por debajo del cobrado neto (`E_TOTAL`). Después escribe en el orden **insertar, actualizar, borrar**, y las actualizaciones van en **una sola sentencia**: los triggers recalculan al terminar con el estado final, así que ningún paso intermedio baja el total por debajo de lo cobrado.
- **Límite.** Un pedido ya pagado por completo no baja de total; el reembolso solo existe en `cancelado` y `devuelto` (RN-PAG-03). La pantalla muestra el `E_TOTAL`.
- **Advertencias** (no son error) en `resultado.advertencias`: `{codigo:'PRECIO_CAMBIO', item, articulo_id, campo:'precio_unitario', precio_enviado, precio_actual}` solo en ítems nuevos o cambiados y con diferencia mayor que $0,01 frente al calculado; `{codigo:'STOCK', articulo_id, faltante}` si `v_stock.faltante > 0` para un artículo tocado. Es una sola regla para `recibido` y `confirmado`; en `recibido` solo ve la falta que ya existe, porque ese pedido no reserva.
- Salida: `{pedido_id, subtotal, impuestos, total, item_ids, advertencias}`; `item_ids` son todos los ítems resultantes, en el orden de `items`.

`pedido_venta.editar_envio` (requiere conexión)
```json
{ "pedido_id": "uuid",
  "transportadora?": "texto | null",
  "guia?": "texto | null",
  "entrega_tipo?": "transportadora | propia | recoge",
  "envio_costo?": 0,
  "envio_cobrado?": 0 }
```
- Solo se cambian las claves que **vienen** (la presencia de la clave decide, no su valor). Sin ninguna clave editable, `DATOS_INVALIDOS`.
- **Estado (`E_ESTADO`), evaluado antes que los valores y por presencia de la clave:**
  - `recibido` y `confirmado`: todas las claves.
  - `finalizado`: solo `transportadora` y `guia` (se completan después, RF-VEN-05). Mandar `entrega_tipo`, `envio_costo` o `envio_cobrado`, aunque el valor sea igual al guardado, da `E_ESTADO`. Es regla de la op: `pv_candado` (0011) solo cubre `envio_costo` y `envio_cobrado`, no `entrega_tipo`.
  - `cancelado` y `devuelto`: ninguna clave (`E_ESTADO`).
- `transportadora` y `guia`: `null` o texto vacío borran el valor. En `envio_costo`, `envio_cobrado` y `entrega_tipo`, `null` da `DATOS_INVALIDOS`; `envio_costo` y `envio_cobrado` son números ≥ 0 (`DATOS_INVALIDOS`); `entrega_tipo` fuera de la lista, `DATOS_INVALIDOS`. La op no valida el costo según `entrega_tipo` (RN-VEN-04 es informativa), ni limpia `transportadora` y `guia` al cambiar `entrega_tipo`.
- Bajar `envio_cobrado` hasta dejar el total por debajo del cobrado neto da `E_TOTAL` (0017).
- Salida: `{pedido_id, transportadora, guia, entrega_tipo, envio_costo, envio_cobrado, total}`.

**Cliente y pruebas (T-M1-20).** Archivos: crear `supabase/migrations/0019_ops_pedido_venta.sql` (las tres funciones y sus filas en `tipos_op`; la lógica de precios de `editar_items` repite la de 0010, deuda consciente como 0018, y **no** se toca `op_pedido_venta_crear`); crear `tests/db/op_pedido_venta_posterior.test.mjs` (carga las migraciones de `op_orden_compra_posterior.test.mjs` más 0010 y 0019; usa `pedido_venta.crear` como fixture y inserta los cobros por SQL; `pago.cobrar` llegó después, con T-M1-21, y ese fixture sigue valiendo); crear `tests/integration/op_pedido_venta_posterior.test.mjs` (dos conexiones: `cambiar_estado` concurrente sobre el mismo pedido); modificar `apps/web/src/infra/sync/tiposOp.ts` (tres entradas con `admiteOffline: false` y su esquema Zod, y el comentario de cabecera), `apps/web/src/ui/pendientes/resumen.ts` (`resumirOp` de los tres tipos) y la prueba de `tiposOpPosteriores`; actualizar la fila 0019 de §4.2 y `TASKS.md`. No cambian `sync_pull` ni las vistas, y el servidor simulado es genérico. Casos mínimos: uno feliz y uno por cada código de cada op; cobro parcial con cambio del ítem A por el B (sin `E_TOTAL` intermedio); `entrega_tipo` en un `finalizado`; los triggers forzados una vez, para confirmar que la op responde antes con su código.

`orden_compra.registrar`
```json
{ "orden": { "id","proveedor_id","modalidad":"inmediata|encargo|apertura","fecha","fecha_esperada","condicion_pago","dias_credito","notas" },
  "proveedor_nuevo": { …payload tercero.crear… } | null,
  "items": [ { "id","articulo_id","cantidad","costo_unitario","unidad_origen","cantidad_origen" } ],
  "recepcion": { "id","fecha","notas","items":[ { "id","orden_item_id","cantidad","lote_codigo","fecha_vencimiento" } ] } | null,
  "pagos": [ { "id","medio","valor","fecha","referencia","pagado_por" } ] }
```
Servidor: OC `borrador` → ítems → `pedida` → (si hay) recepción (los triggers suman stock y costo) → pagos (`direccion='pago'`). **Todo atómico.** Compra inmediata = con `recepcion` y `pagos`.

**Implementado en `0008_op_compra.sql` (T-M1-06, CAM-36).** Funciona offline (D-009). Todo `id` es opcional (el servidor lo genera); sin señal, el cliente manda los suyos. Reglas:
- `orden.proveedor_id` **o** `proveedor_nuevo` (uno solo; ninguno o ambos → `DATOS_INVALIDOS`). `proveedor_nuevo` usa `crear_tercero_desde_payload` (0007) forzando `es_proveedor`; con candidatos y sin `resolucion` la op devuelve `revision` (`resultado.candidatos`) y **no escribe nada**; con `resolucion` (`usar_existente` / `crear_igual`, dentro de `proveedor_nuevo`) continúa. Proveedor inexistente → `E_REF`.
- `modalidad`: `inmediata` (por defecto), `encargo` o `apertura` (ver abajo); otra → `DATOS_INVALIDOS`. `condicion_pago` solo `contado` (D-005); crédito → `DATOS_INVALIDOS`.
- `items` no vacío; `cantidad > 0`, `costo_unitario >= 0`, artículo existente (`E_REF`). El total lo calcula el servidor.
- `recepcion.items[]` apunta al ítem por `orden_item_id` o por su posición `item` (base 0, para ids generados por el servidor). Ítem ajeno → `E_REF`; recibir más de lo pedido (sumando filas) → `E_SOBRE_RECEPCION` ([E8], RN-COM-01); artículo con `controla_vencimiento` sin `fecha_vencimiento` → `E_VENCIMIENTO` (RN-COM-02). Lotes, stock y costo promedio los fijan los triggers de 0001.
- `inmediata`: exige recepción **total** (`E_RECEPCION`) y pagos que sumen **exactamente** el total (`E_PAGO`). `encargo`: recepción opcional (parcial o total) y pagos opcionales, sin superar el total (`E_PAGO`).
- Pagos: `valor > 0`, `medio` válido (si no, `DATOS_INVALIDOS`), `pagado_por` debe ser socio (`E_REF`). Fechas de orden, recepción y pagos: hasta mañana (`E_FECHA`); por defecto la de la orden.
- Atomicidad: cualquier fallo deshace proveedor nuevo, orden, recepción, movimientos y pagos ([E1]); la op fallida no se registra y se puede reenviar. Idempotencia por `op_id` (`ya_aplicada`, sin duplicar proveedor).
- Salida: `{orden_id, proveedor_id, estado, total, item_ids, recepcion_id, pago_ids}`. Como en 0009, `ordenes_compra.op_id` queda nulo (el manejador no recibe el `op_id`).
- **`modalidad: "apertura"` (CAM-90, `0012_compra_apertura.sql`, RN-COM-04):** la `0012` reemplaza la función con `create or replace` (la `0008` no se edita) y añade `apertura` a `v_modalidades`. Exige recepción **total** (`E_RECEPCION`) y **no admite `pagos`** (`E_PAGO`; un trigger también rechaza cualquier pago directo). Proveedor: el genérico «Inventario inicial», existente (`proveedor_id`) o creado con `proveedor_nuevo`. No cuenta en `compras_periodo` ni genera cuenta por pagar. El resto del contrato no cambia.

**Operaciones posteriores de la orden de compra (T-M1-19, CAM-112, `0018_ops_orden_compra.sql`, hecha; D-018).** `orden_compra.registrar` crea la orden y, si se quiere, la recibe y la paga. Lo que pasa después (recibir, pagar, cancelar) tiene una op cada uno, para no escribir directo en las tablas (regla 4). Son las funciones `op_orden_compra_recibir`, `op_orden_compra_pagar` y `op_orden_compra_cancelar`, cada una con su fila en `tipos_op`, `SECURITY INVOKER` y `search_path = public, extensions` (como 0008). No necesitan `grant` (default privileges de 0014). 0018 trae sus propias validaciones y no toca `registrar`.

Reglas comunes a las tres:
- **Bloqueo.** Abren con `select … from ordenes_compra where id = … and deleted_at is null for update`. Lo ya recibido (`ordenes_compra_items.cantidad_recibida`) y lo ya pagado (suma de `pagos.valor` con `direccion = 'pago'`) se leen después de ese bloqueo. Así dos teléfonos no pueden pagar de más ni recibir doble en la misma orden.
- **Orden de las validaciones.** La función valida antes que los triggers, porque los mensajes de estos no llevan código: `orden_id` ausente o que no es uuid (`DATOS_INVALIDOS`) → la orden existe (`E_REF`) → estado (`E_ESTADO`, que ya existe en ventas) → regla de apertura de `pagar` (`E_PAGO`) → campos (`DATOS_INVALIDOS`, `E_FECHA`, `E_REF`) → `E_VENCIMIENTO` → `E_SOBRE_RECEPCION` o `E_PAGO` por exceso.
- **Fecha** (`recepcion.fecha`, `pagos[].fecha`; no aplica a `cancelar`). Sigue el patrón de 0017, no el de 0008: el cliente manda el día del hecho como `AAAA-MM-DD` de Bogotá; la columna sigue siendo `timestamptz` y se guarda la medianoche de Bogotá de ese día. Si falta, se usa `now()`. Un día posterior a mañana (Bogotá) da `E_FECHA`. Una fecha anterior a la de la orden es válida. Sin conexión el cliente debe mandarla siempre; si no, queda la hora de subida.
- **Ids.** Los `id` de recepción, de sus ítems y de pagos son opcionales; si faltan, el servidor los genera y los devuelve.
- **Idempotencia.** La resuelve `aplicar_ops` por `op_id`. Las filas nuevas dejan `op_id` nulo (como 0009). Un `id` repetido da `E_DUPLICADO` y detiene la cola.

`orden_compra.recibir` (funciona sin conexión, D-009)
```json
{ "orden_id": "uuid",
  "recepcion": { "id","fecha","notas","items":[ { "id","orden_item_id","cantidad","lote_codigo","fecha_vencimiento" } ] } }
```
- Estado `pedida` o `recibida_parcial`; cualquier otro, `E_ESTADO`. Una compra de apertura nace `recibida`, así que `recibir` la rechaza con `E_ESTADO`.
- Validaciones de los campos:
  - `items` no vacío y `cantidad > 0` (`DATOS_INVALIDOS`).
  - `orden_item_id` presente (`DATOS_INVALIDOS`) y de esta orden (`E_REF`).
  - Artículo con `controla_vencimiento`: `fecha_vencimiento` obligatoria (`E_VENCIMIENTO`, RN-COM-02).
  - Lo recibido antes más esta op no supera lo pedido, sumando las filas repetidas de un mismo ítem (`E_SOBRE_RECEPCION`, RN-COM-01).
- Lotes, stock, costo promedio y estado los fijan los triggers de 0001. La fecha de la recepción no cambia la del lote.
- Salida: `{recepcion_id, estado, recibido: [{orden_item_id, cantidad_recibida}]}`; `estado` es el de la orden, y `recibido` lista todos sus ítems, también los de cantidad 0, ordenados por `id`.

`orden_compra.pagar` (funciona sin conexión, D-009)
```json
{ "orden_id": "uuid",
  "pagos": [ { "id","medio","valor","fecha","referencia","pagado_por" } ] }
```
- Estado permitido: cualquiera salvo `cancelada` (`E_ESTADO`). Una compra de apertura no admite pagos: `E_PAGO: una compra de apertura no admite pagos (RN-COM-04)`, como 0012.
- Validaciones de los campos: `pagos` no vacío, `valor > 0` y `medio` válido (`DATOS_INVALIDOS`); `pagado_por`, si viene, es socio (`E_REF`). Lo ya pagado más esta op no supera el `total` de la orden (`E_PAGO`); el `valor` se compara tal cual, como en `registrar`.
- Pagar menos que el total está permitido: queda saldo (D-018).
- Salida: `{pago_ids, pagado, saldo, estado}`; `pagado` es el acumulado de la orden, `saldo = total − pagado` y `estado` es el de la orden, que `pagar` no cambia.

`orden_compra.cancelar` (requiere conexión)
```json
{ "orden_id": "uuid", "motivo": "texto" }
```
- Estado `pedida` (sin recepciones); cualquier otro, también una ya cancelada, `E_ESTADO`.
- `motivo` es texto y queda con contenido tras `btrim` (`DATOS_INVALIDOS`).
- La función hace un solo `update … set estado = 'cancelada', motivo_estado = <motivo>`. `trg_oc_estado` copia el motivo a `eventos_estado` (`entidad = 'orden_compra'`) y deja `motivo_estado` en nulo.
- Los pagos ya registrados no se tocan: el dinero ya salió. Salida: `{orden_id, estado: 'cancelada'}`.

Cliente (T-M1-19):
- Tres entradas en `TIPOS_OP` (`apps/web/src/infra/sync/tiposOp.ts`), con `schema` Zod mínimo: `recibir` (`orden_id`; `recepcion.items` con `.min(1)`), `pagar` (`orden_id`; `pagos` con `.min(1)` y `valor` positivo) y `cancelar` (`orden_id`; `motivo` no vacío). `recibir` y `pagar` con `admiteOffline: true`; `cancelar` con `false`.
- Casos en `resumirOp` (`ui/pendientes/resumen.ts`), una línea por op: «Recibir compra», «Pagar compra» y «Cancelar compra».
- Actualizar el comentario de `tiposOp.ts` y la regla 6 de AGENTS.md: la compra incluye recibir y pagar después.
- La fila local de la orden y su detalle son de T-M5-02. Las ops posteriores no marcan `_pendiente` sobre la fila de la orden.
- `sync_pull` y las vistas no cambian.

Pruebas:
- `tests/db/op_orden_compra_posterior.test.mjs` (PGlite): un caso por requisito (RF-COM-03/05/08, RN-COM-01..04), cada código de error, atomicidad, idempotencia por `aplicar_ops` y el motivo en `eventos_estado` (`estado_anterior = 'pedida'`, `estado_nuevo = 'cancelada'`).
- `tests/integration/op_orden_compra_posterior.test.mjs` (Supabase local, dos conexiones): dos `pagar` concurrentes que juntos superan el total dan una sola `E_PAGO`; dos `recibir` concurrentes que superan lo pedido dan una sola `E_SOBRE_RECEPCION`; `sync_pull` devuelve la orden con sus recepciones y pagos nuevos, y la cancelada.

`gasto.registrar` → `{ id?, fecha?, categoria, concepto?, valor, orden_compra_id?, pedido_venta_id?, pagado_por? }`

**Implementado en `0009_op_gasto_adjunto.sql` (T-M1-07, CAM-37).** Ambas ops funcionan offline (D-009). `id` es opcional (el servidor lo genera).
- **Salida de `gasto.registrar`:** `{id, fecha, categoria, concepto, valor, orden_compra_id, pedido_venta_id, pagado_por}`.
- **Validaciones:** `categoria` no vacía; `valor` numérico, mayor que cero y entero (COP sin decimales) → `DATOS_INVALIDOS`; `fecha` `AAAA-MM-DD` (por defecto hoy en `America/Bogota`; formato inválido → `DATOS_INVALIDOS`; posterior a mañana → `E_FECHA`); `orden_compra_id`, `pedido_venta_id` o `pagado_por` inexistentes o borrados → `E_REF`.
- **Efecto:** el gasto entra a `resumen_periodo` por su `fecha`. Un gasto con `pedido_venta_id` y categoría de flete se rechaza (0015, RN-COS-04).
- **`op_id`:** la idempotencia la da `sync_ops`; el manejador no recibe el `op_id` (en 0003), así que `op_id` queda nulo en `gastos`, `adjuntos`, `ordenes_compra`, `pedidos_venta` y `pagos`, y un `id` repetido con otro `op_id` responde `E_DUPLICADO` (PK; si la fila no tiene registro previo en `sync_ops`, la op queda en `error` y detiene la cola).

`adjunto.vincular` → `{ id?, entidad:'pago'|'gasto'|'recepcion'|'orden_compra'|'tercero', entidad_id, path, mime? }`

Salida: `{id, entidad, entidad_id, path}`. La entidad debe existir y no estar borrada → `E_REF`; `entidad` desconocida, `entidad_id` o `path` ausentes → `DATOS_INVALIDOS`. El archivo ya está en Storage (`soportes`); la op solo lo vincula, y no valida que el objeto exista en el bucket. Un fallo de subida no invalida el registro principal (RF-SYN-09).

`pago.cobrar` · **Implementada en `0020_op_pago_cobrar.sql` (T-M1-21, CAM-116, D-027).** Solo con conexión (D-009): la PWA no la encola. Registra un cobro de un pedido de venta (SPEC RF-PAG-01, RF-PAG-05, RN-PAG-01, RN-PAG-02). Es la vía única **por convención**: la RLS sigue permitiendo insertar en `pagos` por SQL o PostgREST (como D-025). Las alternativas descartadas están en D-027.
```json
{ "id?":"uuid", "pedido_id":"uuid", "valor":40000, "medio":"efectivo|nequi|daviplata|transferencia|tarjeta|otro",
  "fecha?":"2026-11-18", "referencia?":"…", "pagado_por?":"uuid del socio que recibió el dinero" }
```
Firma: `op_pago_cobrar(p jsonb) returns jsonb`, `SECURITY INVOKER`, `search_path = public, extensions`; fila `('pago.cobrar', 'op_pago_cobrar')` en `tipos_op`; la cubre el `REVOKE` por defecto de 0014. **No copia las validaciones de 0017**, que acepta `'-infinity'` como fecha y `NaN` como valor: reutiliza `pv_op_bloquear` y `pv_cobrado_neto` (0019) y `oc_fecha_hecho` (0018).

Orden de las validaciones (la primera que falla da el código):
1. `pv_op_bloquear(p)`: `pedido_id` ausente o no uuid → `DATOS_INVALIDOS`; pedido inexistente o borrado → `E_REF`. Deja el pedido bloqueado (`for update`).
2. `id`, si viene (vacío = ausente), no es uuid → `DATOS_INVALIDOS`. `id` y `pagado_por` se convierten en su paso, no en el `declare`, para respetar este orden.
3. `valor` no numérico, no entero, ≤ 0, `NaN` o infinito; `medio` fuera de la lista → `DATOS_INVALIDOS`. `valor` en texto numérico (`"40000"`) se acepta como en 0017; `referencia` se guarda con `nullif(btrim(…), '')`.
4. `oc_fecha_hecho(p->>'fecha', 'el cobro')`: formato distinto de `AAAA-MM-DD` → `DATOS_INVALIDOS`; posterior a mañana en `America/Bogota` → `E_FECHA`. Sin fecha (o en blanco) se guarda `now()`.
5. `pagado_por` (vacío = ausente): texto que no es uuid → `DATOS_INVALIDOS`; uuid que no es socio → `E_REF`.
6. Estado distinto de `recibido` o `confirmado` (RN-PAG-02) → `E_ESTADO`. La op lo comprueba siempre: para `finalizado` y `devuelto` el trigger `pagos_candado` (0011) lanza `RN-PAG-01: …`, que `aplicar_ops` devolvería como `ERROR_INTERNO`.
7. `pv_cobrado_neto(pedido) + valor > total` → `E_SOBREPAGO`; no se inserta nada.

Efecto: inserta **una fila en `pagos`** con `direccion = 'cobro'`, `pedido_venta_id = pedido_id` y los campos del payload. No cambia el estado del pedido ni toca `movimientos_inventario`. Los triggers `pagos_candado` (0011) y `pagos_sobrepago` (0017) aplican las mismas reglas por cualquier ruta; la op valida antes para devolver un código estable.

Salida: `{pago_id, pedido_id, valor, cobrado_neto, saldo}`, donde `cobrado_neto` es el previo más `valor` (ya incluye este cobro) y `saldo = total − cobrado_neto`. Idempotencia por `op_id` en `sync_ops` (`ya_aplicada` con el mismo resultado); `pagos.op_id` queda nulo. La pantalla genera `id` (UUID v7) y `op_id` una vez por intento y los reutiliza en cada reintento hasta recibir `ok` o `ya_aplicada` (como D-026): un reintento con otro `op_id` choca entonces con la clave de `pagos` (`E_DUPLICADO`) en vez de duplicar el cobro, si aún queda saldo y el pedido sigue abierto; si no, sale antes `E_SOBREPAGO` o `E_ESTADO` (ver el primer límite conocido).

**Límites conocidos.**
- Un reintento concurrente con el mismo `op_id` espera el bloqueo del primero y puede responder `E_SOBREPAGO` o `E_ESTADO` aunque el cobro sí entró (igual que `cambiar_estado`). La PWA relee el pedido y, si el pago con ese `id` existe, lo trata como éxito.
- «Registrar cobro y finalizar» son dos ops en orden, sin atomicidad entre ellas (D-027): la pantalla de T-M4-05b envía `pago.cobrar` y luego `pedido_venta.cambiar_estado`. Si el cobro entra y la finalización falla (`E_STOCK`, `E_ENVIO`…), el pedido queda `confirmado` con el cobro y la pantalla ofrece «Finalizar» sin volver a cobrar.

**Fuera de alcance:** `soporte_path`. El comprobante se vincula con `adjunto.vincular` (`entidad: 'pago'`) usando el `pago_id` de la salida.

**Cliente y pruebas (T-M1-21).**
- Crear `supabase/migrations/0020_op_pago_cobrar.sql`: la función y su fila en `tipos_op`.
- Crear `tests/db/op_pago_cobrar.test.mjs`: carga las migraciones de `op_pedido_venta_posterior.test.mjs` más 0020 y usa `pedido_venta.crear` como fixture; `finalizado`, `cancelado` y `devuelto` se fuerzan por SQL como en esa prueba. Casos: un cobro válido; uno por cada causa de la lista de validaciones (incluye `E_REF` por pedido y por `pagado_por`, `valor` `NaN`, fecha `-infinity`, y `E_ESTADO` en `finalizado`, `cancelado` y `devuelto`, nunca `ERROR_INTERNO`); un cobro parcial (`saldo = total − valor`) y un segundo que deja `saldo = 0`; `E_SOBREPAGO` sin fila nueva; el mismo `op_id` reenviado da `ya_aplicada` sin duplicar; con un cobro parcial (total 40.000, cobro 10.000), el mismo `id` con otro `op_id` da `E_DUPLICADO` y queda una sola fila.
- Modificar `tests/integration/reembolsos.test.mjs`: dos `pago.cobrar` concurrentes por `aplicar_ops` sobre el saldo completo de un pedido confirmado **sin cobros** (no sirve `pedidoListo`, que ya cobra), con el patrón de rondas de ese archivo: uno `ok`, uno `E_SOBREPAGO`, cobrado neto = total. La prueba por SQL que ya existe se queda.
- Modificar `tests/integration/ops_extremo_a_extremo.test.mjs`: el cobro por `POST /pagos` (el primero) pasa a `pago.cobrar` por `aplicar_ops`; el rechazo de sobrepago por PostgREST se queda. `entorno.mjs` (`pedidoListo`) no cambia.
- Modificar `apps/web/src/infra/sync/tiposOp.ts`: entrada `pago.cobrar` con `admiteOffline: false`, esquema Zod (`pedido_id` texto, `valor` entero positivo, `medio` en la lista; `id`, `fecha`, `referencia` y `pagado_por` opcionales) y el comentario de cabecera. Modificar `apps/web/src/ui/pendientes/resumen.ts`: «Cobro · {valor}» con `formatCOP` (por consistencia con 0019; una op solo online no entra en la outbox). Prueba en `apps/web/src/infra/sync/tiposOpPosteriores.test.ts`. `pago.reembolsar` sigue fuera de `TIPOS_OP`: lo añade T-M4-08.
- Actualizar la fila 0020 de §4.2 a «Hecha» y `TASKS.md`. No cambian `sync_pull` ni las vistas.

**Total del pedido al peso (T-M1-22, CAM-117, `0021_total_al_peso.sql`; RN-VEN-06, D-029).** `pago.cobrar` solo acepta pesos enteros y `total` puede quedar con centavos (14.999 con 5 % de descuento → 14.249,05): un pedido así no se puede pagar completo ni finalizar. Las alternativas descartadas están en D-029.

La migración hace lo siguiente. Cada función que reemplaza declara su `search_path` en la propia definición, porque un `create or replace` sin `set` pierde el que tuviera: `public` en `pv_total`, `trg_pv_totales` y `trg_pv_estado` (este lo recibió de 0004, no se ve en 0001); `public, extensions` en las dos ops.

1. Crea `pv_total(subtotal numeric, descuento numeric, impuestos numeric, envio numeric) returns numeric` (`immutable`): `round(subtotal − descuento + impuestos + envio)` al peso; la mitad sube. Los pasos 2 a 4 calculan el total solo con esta función. `trg_pv_validar` (0015) no cambia: su copia de la suma solo rechaza totales negativos.
2. Reemplaza la función `trg_pv_totales` (versión de 0017): `new.total := pv_total(…)`. Excepción al recálculo: en un `update` de un pedido que **ya estaba** `finalizado`, `devuelto` o `cancelado`, `new.total := old.total`. Sin ella, cambiar la guía de un pedido cerrado con centavos le reescribiría el total: el candado `pv_candado` (0011) corre antes que el trigger `pv_totales` y no detectaría el cambio. Un pedido cerrado con centavos solo puede venir de cobros insertados directo en `pagos` antes de 0021. La regla `E_TOTAL` no cambia (el total no puede quedar por debajo de lo cobrado neto).
3. Reemplaza `trg_pv_estado` (0001), que al finalizar recalcula el total **sin redondear** y lo compara con lo cobrado: pasa a comparar con `pv_total(…)`. Sin esto, un pedido de 14.249,05 cobrado por 14.249 no se puede finalizar.
4. Reemplaza `op_pedido_venta_editar_items` y `op_pedido_venta_editar_envio` (0019) para que la validación previa de `E_TOTAL` use `pv_total(…)`, igual que el trigger.
5. Corrige los pedidos abiertos con centavos: `update pedidos_venta set total = round(total) where estado in ('recibido','confirmado') and total <> round(total);` (el trigger calcula ese mismo valor). Los pedidos cerrados se dejan como están y los documentos ya emitidos no cambian (regla 8 de `AGENTS.md`).

No cambian `subtotal`, `impuestos`, `v_ventas_pedido` (ventas netas y utilidad salen de los componentes), el contrato de ninguna op, `sync_pull` ni las compras.

**Despliegue y riesgos.** La migración modifica datos y es solo hacia adelante. Las ops exigen cobros enteros pero la tabla no (`pagos.valor` es `numeric(14,2)`). Si lo cobrado neto de un pedido abierto supera su total redondeado, la migración aborta con `E_TOTAL` sin aplicar nada. Antes de aplicarla se ejecuta `select id from pedidos_venta where estado in ('recibido','confirmado') and total <> round(total) and pv_cobrado_neto(id) > round(total);`: si devuelve filas, se detiene el despliegue y el socio decide qué hacer con ese cobro. Una PWA sin actualizar puede mostrar una vista previa que difiere hasta en 0,50; se guarda el total que calcula el servidor.

**Límites conocidos.** El desglose puede diferir del total en hasta 0,50 pesos; en T-M4-07 se decide si la remisión y la factura muestran una línea «Ajuste por redondeo». Un cobro con centavos escrito directo en `pagos` (D-027) deja un saldo que `pago.cobrar` no puede completar.

**Cliente y pruebas (T-M1-22).**
- Crear `supabase/migrations/0021_total_al_peso.sql`.
- Crear `tests/db/total_al_peso.test.mjs` (`[RN-VEN-06]`). Carga las migraciones de `op_pedido_venta_posterior.test.mjs` más 0020; los casos de datos previos se preparan y 0021 se aplica después. Casos:
  - 14.249,05 (1 unidad de 14.999 con 5 % de descuento) queda en 14.249, con `subtotal` e `impuestos` intactos; `pago.cobrar` por el total deja `saldo = 0` y `pedido_venta.cambiar_estado` lo finaliza.
  - 14.249,50 (1 unidad de 28.499 con 50 % de descuento) queda en 14.250.
  - `editar_items` y `editar_envio` devuelven el total redondeado.
  - No dan `E_TOTAL` cuando solo el valor sin redondear queda por debajo de lo cobrado.
  - Datos previos: un pedido abierto con centavos queda redondeado al aplicar 0021; un `cancelado` con centavos no cambia.
  - Un pedido creado, cobrado y finalizado **antes** de 0021 (cobro por SQL directo en `pagos` de 14.249,05, con stock y `entrega_tipo = 'recoge'`) conserva su total al cambiar la guía y al devolverlo. Creado después ya nacería redondeado y no ejercitaría la excepción.
  - Con un cobro directo de 14.249,05 en un pedido `confirmado`, aplicar 0021 falla con `E_TOTAL` y el total no cambia.
  - `pg_proc.proconfig` de las cinco funciones tiene `search_path`.
- Modificar `apps/web/src/domain/totals/totales.ts`: `total` redondeado al peso (BigInt, con `dividirRedondeado(centavos, 100n)`) y su comentario de cabecera.
- Modificar `apps/web/src/domain/totals/totals.test.ts`: la propiedad del total pasa a «entero, igual a la suma en centavos redondeada con la mitad hacia afuera del cero».
- Modificar `apps/web/src/domain/paridad.test.ts`: añadir `0019` y `0021` a las migraciones, con un caso fijo de 14.249,50.
- Actualizar la fila 0021 de §4.2 y `TASKS.md`. No se modifica el código de la pantalla: la vista previa de «Nuevo pedido» sale de `calcularTotales`.

`pago.reembolsar` · **Implementada en `0017_reembolsos.sql` (T-M1-18, spec T-M1-17, CAM-97).** Solo con conexión (D-009): la PWA no lo encola. Devuelve al cliente dinero ya cobrado de un PV `cancelado` o `devuelto` (SPEC RF-PAG-04..06, RN-PAG-02..07). Lo que sigue es el contrato que 0017 cumple.
```json
{ "id?":"uuid", "pedido_id":"uuid", "valor":40000, "medio":"efectivo|nequi|daviplata|transferencia|tarjeta|otro",
  "motivo":"texto obligatorio", "fecha?":"2026-11-18", "referencia?":"…", "pagado_por?":"uuid de socio" }
```
Firma: `op_pago_reembolsar(p jsonb) returns jsonb`, `SECURITY INVOKER`, `search_path` fijo; se registra con `insert into tipos_op values ('pago.reembolsar','op_pago_reembolsar')`; la cubre el `REVOKE` por defecto de 0014 (sin `grant` masivo).

El servidor bloquea el pedido (`for update`), calcula `cobrado_neto = Σ cobros − Σ reembolsos` e inserta **una fila en `pagos`** con `direccion = 'reembolso'`, `pedido_venta_id`, `valor` positivo, `medio`, `motivo`, `referencia` y `pagado_por`. No cambia el estado del pedido ni toca `movimientos_inventario`.

| Regla | Error |
|---|---|
| `valor` numérico, > 0 y entero; `medio` válido; `motivo` no vacío; formato o tipo inválido | `DATOS_INVALIDOS` |
| `fecha` (fecha sin hora, por defecto hoy en `America/Bogota`; hasta mañana). Se guarda en `pagos.fecha` (timestamptz) como `((p->>'fecha')::date)::timestamp at time zone 'America/Bogota'`, para no correr el día | `E_FECHA` |
| Pedido inexistente o borrado; `pagado_por` que no es socio | `E_REF` |
| Estado distinto de `cancelado` o `devuelto` | `E_ESTADO` |
| `valor` > `cobrado_neto` (incluye `cobrado_neto = 0`); no se inserta nada | `E_SOBREPAGO` |

Salida: `{pago_id, pedido_id, valor, cobrado_neto_restante, por_reembolsar}` (`por_reembolsar = cobrado_neto_restante > 0`). Idempotencia por `op_id` en `sync_ops` (`ya_aplicada` con el mismo resultado); `pagos.op_id` queda nulo como en 0008 a 0010.

**Esquema de 0017 (solo hacia adelante, sin editar 0001).**
1. **CHECK de `pagos`.** Los de `direccion` y de ligadura son anónimos en 0001. La migración los busca en `pg_constraint` por definición (`contype = 'c'` y que mencione `direccion`), los borra y crea tres con nombre: `pagos_direccion_chk` (`direccion in ('cobro','pago','reembolso')`), `pagos_ligadura_chk` (`cobro` y `reembolso` exigen `pedido_venta_id` y no `orden_compra_id`; `pago` al revés) y `pagos_motivo_chk` (`motivo` no vacío si `direccion = 'reembolso'`). `valor > 0` se conserva: el reembolso es una fila positiva con su propia dirección, no un cobro negativo.
2. **Columna** `pagos.motivo text`.
3. **Objetos nuevos o reemplazados** (lista cerrada): `op_pago_reembolsar`, la fila de `tipos_op`, los triggers de abajo, la vista `v_por_reembolsar`, y las funciones `resumen_periodo`, `sync_pull` y `pv_totales` (reemplazadas por completo con `create or replace` o `drop` + `create`; `pv_totales` solo añade la regla `E_TOTAL`). No se toca ninguna otra función.

**Triggers de `pagos` y su orden.** Postgres dispara los `BEFORE` por orden alfabético de nombre, así que el candado de 0011 gana a los nuevos. Valen para cualquier ruta (op, RPC o SQL directo).

| Orden | Trigger | Evento | Regla | Código |
|---|---|---|---|---|
| 1 | `pagos_candado` (0011) | insert, update, delete de cobros | PV `finalizado`/`devuelto` no admite cobros (RN-PAG-01); no mira reembolsos | el de 0011 |
| 2 | `pagos_reembolso_candado` (nuevo) | update y delete de reembolsos | No se editan ni se borran (RN-PAG-05) | `E_PAGO_INMUTABLE` |
| 2 | ídem | insert de reembolsos | Orden de validación: (a) estado `cancelado`/`devuelto` (RN-PAG-03); (b) `motivo` no vacío; (c) `valor ≤ cobrado_neto` (RN-PAG-04) | `E_ESTADO`; `DATOS_INVALIDOS`; `E_SOBREPAGO` |
| 3 | `pagos_sobrepago` (nuevo) | insert y update del `valor` de cobros | PV `cancelado` → rechazar (RN-PAG-02); PV `recibido`/`confirmado` con `cobrado_neto` + valor por encima del `total` | `E_ESTADO`; `E_SOBREPAGO` |
| 3 | ídem | update y delete de cobros en PV `cancelado`/`devuelto` | Los cobros no se editan ni se borran: dejarían `cobrado_neto` fuera de `0 ≤ cobrado_neto ≤ total` | `E_ESTADO` |

El ID de la regla (RN-PAG-nn) va **dentro del mensaje**, no como prefijo: `aplicar_ops` solo reconoce como código lo que cumple `^[A-Z][A-Z0-9_]*:` y un prefijo con guion saldría como `ERROR_INTERNO`.

Los triggers 2 y 3 toman primero `select … from pedidos_venta where id = new.pedido_venta_id for update`, para que dos cobros o reembolsos simultáneos no se sumen por encima del tope. Además `pv_totales` rechaza con `E_TOTAL` dejar `total < cobrado_neto` (solo cuando `total` cambia). Desde SQL directo el error sale como excepción con el prefijo del código. Casos de prueba (`tests/db/reembolsos.test.mjs`): uno por RN-PAG-02 a 07 y por E16, E17 y E18, cada uno con su error esperado, además de la regresión de 0011 (un cobro en un PV finalizado sigue rechazado). El bloqueo `for update` no se puede probar en PGlite (una sola conexión): T-M1-18 exige además `tests/integration/reembolsos.test.mjs` (dos conexiones sobre el último saldo) y un caso de `pago.reembolsar` en `ops_extremo_a_extremo.test.mjs`.

**Lecturas.**
- `v_ventas_pedido` y `v_cuentas_por_cobrar` no cambian (RN-PAG-06).
- Vista nueva `v_por_reembolsar` (`security_invoker`): `pedido_id`, `cliente_id`, `cliente`, `estado`, `total`, `cobrado`, `reembolsado`, `por_reembolsar` (todas numéricas salvo `estado`, `cliente`) para PV `cancelado`/`devuelto` con `cobrado − reembolsado > 0`. Se lee **online**, no se espeja en Dexie.
- `resumen_periodo` agrega la columna `reembolsos` (cambia el tipo de retorno, por eso `drop` + `create`; se parte de la versión de 0012); la utilidad neta no cambia.
- `sync_pull` (0005): 0017 la reemplaza. El filtro del arreglo `pagos` de cada pedido pasa de `direccion = 'cobro'` a `direccion in ('cobro','reembolso')` (el `greatest(updated_at…)` de 0005 no filtra por dirección y no cambia); el campo `direccion` los distingue y el cliente suma `cobrado_neto` separando ambos. Un reembolso mueve el cursor del pedido. Los PV `cancelado`/`devuelto` sin `finalizado_en` reciente no entran al snapshot inicial: su detalle y sus reembolsos se piden online.

**Validaciones del servidor (migración 0015, T-M1-15, H-05/H-07/H-08, D-015).** Triggers INVOKER que valen para cualquier ruta de escritura; el error lleva el ID de la regla. Pruebas: `tests/db/validaciones_pedido.test.mjs`.
- Al pasar a `finalizado`: descuento ≤ subtotal y total ≥ 0 (RF-VEN-03; `pedido_venta.crear` ya lo rechaza con `DATOS_INVALIDOS` desde 0010); con `entrega_tipo = 'transportadora'`, `envio_costo > 0` (RF-VEN-05).
- Pasar a `cancelado` o `devuelto` exige `motivo_estado` no vacío (RF-VEN-05).
- `documentos`: poner `anulado_en` exige `motivo_anulacion` no vacío, y ese motivo no cambia después (RN-DOC-02).
- Flete, una sola vía (RN-COS-04): `pedidos_venta.envio_costo`; insertar un gasto con `pedido_venta_id` y categoría flete, envío, transporte o transportadora falla con `E_FLETE` (`gasto.registrar` lo devuelve como código de error de la op).
- Ajuste y merma ya exigían motivo desde 0013 (RF-INV-03).

**Candado de pedidos finalizados (migración 0011, H-02).** No es una op, sino triggers que valen para cualquier ruta de escritura. En un PV `finalizado` o `devuelto`:
- `pv_candado` rechaza (`RN-VEN-03`) cualquier cambio de `subtotal`, `descuento_valor`, `impuestos`, `total`, `envio_cobrado` o `envio_costo` en la cabecera.
- `pvi_candado` rechaza (`RN-COS-02`) cambiar `costo_unitario` de sus ítems.
- `pagos_candado` rechaza (`RN-PAG-01`) insertar, editar o borrar sus cobros (solo filas con `direccion = 'cobro'`).
- Siguen permitidos: la transición `finalizado → devuelto` con su reposición de stock, las notas y los demás campos no monetarios. Al finalizar el padre aún está `confirmado`, así que `trg_pv_estado` fija el costo sin chocar; `pv_candado` se dispara antes de `pv_totales` (orden alfabético de triggers).

### 4.4 Contrato `sync_pull(desde timestamptz default null) → jsonb` (migración 0005, D-009)

Un solo cursor y un snapshot en una respuesta. Sin cursores por tabla, sin `has_more`, sin parámetros de límite o stock. `SECURITY INVOKER` (la RLS aplica: quien no es miembro recibe todo vacío), `search_path` fijo, solo lectura.

Entrada: `desde` = cursor devuelto en la llamada anterior; `null` = sincronización inicial. El cliente le resta **2 minutos** (constante) antes de enviarlo: los upserts son idempotentes.

Salida:
```json
{ "server_time":"…",
  "cursor":"2026-11-17T15:04:05.123456Z",
  "catalogo": { "productos":[…], "articulos":[…], "listas_precio":[…], "precios":[…], "unidades":[…] },
  "terceros": [ … ],
  "configuracion": [ { "clave","valor","updated_at" } ],
  "pedidos_venta":  [ { …cabecera…, "items":[…], "pagos":[…cobros (y reembolsos desde 0017)…] } ],
  "ordenes_compra": [ { …cabecera…, "items":[…], "recepciones":[ { …, "items":[…] } ], "pagos":[…pagos…] } ],
  "stock": [ { "articulo_id","fisico","comprometido","en_camino","disponible_para_prometer","faltante","costo_promedio" } ] }
```
- **Cursor único:** máximo `updated_at` de lo devuelto; si no hubo cambios, el mismo `desde` recibido. Con base vacía y `desde = null` el `cursor` es `null`: el cliente conserva el que tenía. Comparación estricta (`updated_at > desde`), así un cambio aparece una sola vez. El cursor **no** incluye `stock`.
- **Padre e hijos:** los hijos viajan dentro del padre. Un cambio en un ítem, una recepción o un ítem de recepción mueve el `updated_at` del padre (`touch_padre`, 0002; versión vigente en 0006, que no toca al padre cuando en un ítem de pedido solo cambió `costo_unitario`). Los pagos no tocan al padre: `sync_pull` también compara `max(pagos.updated_at)` del pedido o la compra.
- **Snapshot inicial (`desde = null`):** catálogo, terceros y configuración completos; `pedidos_venta` en estado `recibido` o `confirmado`, o con `finalizado_en` en los últimos 90 días; `ordenes_compra` en `borrador`, `pedida` o `recibida_parcial`, o con `fecha` en los últimos 90 días. El resto se pide bajo demanda (online).
- **Con cursor:** todo lo que cambió, sin filtro de ventana (si un pedido viejo cambia, llega).
- **Borrado lógico:** las filas con `deleted_at` viajan marcadas. `precios`, `listas_precio` y `unidades` no tienen `deleted_at`: un borrado físico no se propaga; se corrige repitiendo la sincronización inicial (limpiar el cache y volver a llamar con `desde = null`).
- **Stock:** siempre completo (derivado de `v_stock` + `costo_promedio`), sin cursor; no mueve el cursor. No se replica `movimientos_inventario`; el kardex se consulta online.
- Fuera de esta versión: gastos y adjuntos (los escribe el cliente; se leen online).


### 4.5 Otras RPC
`emitir_documento`, `anular_documento`, `resumen_periodo`, `precio_para` (ya en 0001). Cambios de estado y cobros: ops de §4.3 (0019, 0020). Edición de maestros: `UPDATE` directo (RLS) **o** RPC; en ambos casos los triggers de 0001 son la autoridad. Contrato de las RPC sin cambios. `ping()` devuelve `1` (solo `authenticated`, 0014); es la única definición de `ping()`.

Triggers que cierran lo que se salta `aplicar_ops`, por migración:
- **0011:** pedidos finalizados no se reescriben (arriba).
- **0013 (H-03):** inserts de pedidos u órdenes en estado distinto del inicial; edición de `consecutivos` (solo avanza `emitir_documento`) y de `costo_promedio`; borrado de recepciones; archivado de pedidos finalizados; ajustes o mermas sin motivo.
- **0016 (H-16):** un insert directo en `movimientos_inventario` solo admite `ajuste` y `merma`; `compra`, `venta` y las devoluciones nacen únicamente de recepciones, finalizaciones y devoluciones de pedido.

## 5. Cliente: datos locales y sincronización

### 5.1 Esquema Dexie (v1, `infra/db/db.ts`)
Las versiones solo agregan (`version(n).upgrade`); nunca se borra la base (regla 10).
```
terceros:        'id, nombre, telefono, numero_documento, *roles, _pendiente'
productos:       'id, nombre'
articulos:       'id, producto_id, nombre'
unidades:        'codigo'
listas_precio:   'id'
precios:         'id, [lista_id+articulo_id]'
pedidos_venta:   'id, estado, cliente_id, fecha, _pendiente'      // items y pagos embebidos
ordenes_compra:  'id, estado, proveedor_id, fecha, _pendiente'    // items, recepciones y pagos embebidos
gastos:          'id, fecha, _pendiente'
stock:           'articulo_id'
configuracion:   'clave'
outbox:          'op_id, estado, created_at'       // estado: pendiente|error|revision
adjuntos_locales:'id, op_id, estado'               // blob, mime y estado de subida en la misma fila
sync_meta:       'tabla'                           // una sola fila, tabla='global': {cursor, last_sync} (D-009)
kv:              'clave'                           // dashboard cacheado, device_id, preferencias
```
De dónde sale cada tabla:

| Tabla | Origen |
|---|---|
| `productos`, `articulos`, `unidades`, `listas_precio`, `precios`, `stock`, `configuracion` | `sync_pull`, tal cual |
| `terceros` | `sync_pull`; el puller deriva `roles` de `es_cliente` y `es_proveedor` (D-016) |
| `pedidos_venta`, `ordenes_compra` | `sync_pull`, con hijos y pagos embebidos (en pedidos, cobros y, desde 0017, reembolsos) |
| `gastos` | **No** vienen por `sync_pull`: solo existen los creados en este dispositivo, con `_pendiente = op_id`; tras subir, la fila se conserva con el mismo `id`. Los gastos de otros dispositivos se leen online |
| `outbox`, `adjuntos_locales`, `kv` | Solo locales; nunca se limpian al cerrar sesión |

- **Registros creados offline** viven en las mismas tablas con `_pendiente = op_id`, para que las listas los muestren con ⏳. Al aplicarse la op, el siguiente pull trae la fila del servidor y reemplaza a la local (mismo `id`).
- **Ciclo de vida de la outbox:** nace `pendiente`; `ok` o `ya_aplicada` borran la fila y quitan `_pendiente`; `error` la marca `error` con el código y el mensaje; `revision` la marca `revision`. **No existe `bloqueada`** (D-009) (eliminada de `EstadoOutbox` en T-M2-05).
- **Fotos (T-M2-08):** `lib/imagen.ts` comprime a WebP (lado largo ≤ 1280 px, ≈ ≤ 150 KB; JPEG si el navegador no codifica WebP). `adjuntosService.guardar` las deja en `adjuntos_locales` (`id` uuid, `op_id` de la op principal, `entidad`, `entidad_id`, `path`, `mime`, `blob`). `path` en el bucket `soportes`: `<entidad>/<entidad_id>/<id>.<webp|jpg>`. Estados: `local` → `subiendo` → `subida` → `vinculada` (borra el blob) o `error` (con `error`). Solo se sube cuando la op principal ya no está en outbox; el vínculo es `adjunto.vincular` con `op_id` = `id` del adjunto (idempotente). Reintento manual: `pendientesService.subir` invoca `adjuntos.subirListas()` tras las ops.
- **Se leen online, sin espejo local:** el historial de estados (`eventos_estado`), `v_por_reembolsar`, los pagos de pedidos fuera del snapshot, el kardex y los gastos de otros dispositivos.

### 5.2 Escritor (`infra/sync/writer.ts`)
```
commit(op):
  1. Zod-validar payload.
  2. Intentar rpc aplicar_ops({ ops: [op] }) con AbortController (8 s).
       ok|ya_aplicada → quitar _pendiente y borrar la fila de outbox si existe → fin.
       revision       → UI de decisión; reenviar con resolucion; (si no hay red, dejar en outbox "revision").
       error          → lanzar error de dominio (mostrar); NO encolar.
       fallo de red/timeout → paso 3 solo si el tipo admite offline; si no, "Requiere conexión".
  3. Transacción Dexie: filas locales con _pendiente + put en outbox (estado "pendiente") + blobs.
```
- **Fallo de red** = `TypeError`, `AbortError`, timeout o 502-504 del gateway. **Rechazo del servidor** = error PostgREST con código SQLSTATE o `status:error` en el resultado de la op. No confundirlos. Todo lo demás (401, 429, otros 5xx) significa «no se aplicó»: se encola con aviso (la op no queda registrada y se puede reenviar), y un 401 pide volver a entrar conservando los datos.
- **Online:** `navigator.onLine` es solo una pista (si es `false`, se salta el intento y se encola); la verdad es el resultado de la petición.
- **Nada** reintenta en segundo plano. `pendientesService.subir(opIds)` solo se invoca desde la UI (botón).
- **Subida de varias ops:** el cliente las envía **de una en una**, por orden de `created_at`, y se detiene en la primera cuyo resultado no sea `ok` ni `ya_aplicada` (RF-SYN-07; cierra H-12). Las siguientes siguen `pendiente` hasta que el usuario resuelva la que falló, así una dependiente (`adjunto.vincular` tras `gasto.registrar`) nunca se envía antes que su base. El servidor sigue aceptando lotes (D-013), pero el cliente no los usa. Estado de la fila según `status`: `ok` y `ya_aplicada` → se borra; `error` → `error` (con `error: {codigo, mensaje}`); `revision` → `revision` (con `resultado: {candidatos}`).
- **Resolución de una `revision`:** la UI de decisión escribe la `resolucion` elegida dentro de `datos` de la misma fila y la devuelve a `pendiente` (no es edición del usuario). La fila local `_pendiente` se conserva hasta resolver; con `usar_existente`, el siguiente pull trae el registro real y reemplaza la fila provisional.

### 5.3 Centro de pendientes (`ui/pendientes/`)
Lista con resumen legible por tipo (p. ej. "Compra a Don Luis · 10 × Café Sierra · $100.000 · hace 2 d"), checkbox, **Descartar** (confirma; borra blobs) y **Subir seleccionados**. Resultado por fila (✔/⚠/✖). Banner global: "N sin subir (el más viejo: hace X)". **Exportar JSON** (D-009); sin Editar ni Importar.

Formato del JSON exportado: `{ "version": 1, "device_id": "…", "exportado_en": "ISO UTC", "ops": [ { "op_id", "tipo", "datos", "estado", "created_at" } ] }`. No incluye los blobs de fotos (el archivo avisa cuántas fotos locales quedan sin exportar).

### 5.4 Puller
- Se ejecuta al abrir la app, al volver a primer plano, tras cada escritura exitosa y por botón "Actualizar". Hace un solo `sync_pull(cursor)` y guarda el cursor en `sync_meta` (`tabla = 'global'`). Sin Realtime (D-009).
- Aplica filas con *last-write-wins* por `updated_at` (ignora filas más viejas que la local ya sincronizada). **No** pisa filas con `_pendiente`.
- Deriva `terceros.roles`; reemplaza `stock` completo en cada llamada.

### 5.5 (Eliminado) Stock estimado offline
Eliminado por D-009. La app muestra el stock del último pull con la etiqueta "datos al …"; los PV pendientes no lo modifican (RF-VEN-08). Se conserva el número de sección.

### 5.6 Dashboard
Online: llamar `resumen_periodo`, `v_ventas_diarias`, `v_ventas_por_articulo`, `v_cuentas_por_cobrar` (esperando pago); guardar el resultado en `kv` con `fetched_at`. Offline: mostrar lo guardado con la etiqueta. **La fuente exacta de cada indicador y la forma del JSON en `kv` se definen al iniciar T-M7 (H4)**, junto con los hallazgos abiertos H-10, H-13 y H-14; la lista de indicadores es la de D-008.

## 6. PWA

- `manifest.webmanifest` (nombre "Camino Col", `display: standalone`, `lang: es-CO`, íconos 192/512 + *maskable*, `theme_color`); `apple-touch-icon` 180; metas `apple-mobile-web-app-capable`. Pantalla "Cómo instalar" (`/instalar`, pública) para iOS (Compartir → Añadir a pantalla de inicio) y Android. Hecho en T-M2-02.
- Service worker: **precache del app shell** y `navigateFallback` a `index.html`. Sin `runtimeCaching`: las llamadas a Supabase no pasan por la caché del SW (equivale a NetworkOnly; los datos viven en Dexie).
- `registerType: 'prompt'`: aviso "Nueva versión disponible — Actualizar"; no recargar con formularios sucios.
- `navigator.storage.persist()` se pide al arrancar y al evento `appinstalled`; el estado se muestra en Ajustes. Contexto iOS (**verificar**): Safari puede purgar datos de sitios no instalados tras ~7 días sin uso; la PWA instalada tiene mejor trato; no hay Background Sync.
- Hosting: sin `_redirects`; Cloudflare Pages sirve `index.html` en las rutas de la app mientras la salida no tenga `404.html` (D-033). `_headers` (CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy`). **Los valores exactos se fijan en T-M8-04**, porque el CSP necesita el dominio del proyecto Supabase de producción.

## 7. PDFs y compartir

**Las plantillas, las columnas y el texto sugerido para compartir se definen al iniciar T-M4-07 (documentos de venta) y T-M5-04 (comprobante de compra).** Lo que sigue es el contrato que no cambia:

- Plantillas en `ui/pdf/`: `Confirmacion`, `Remision` (y `FacturaInterna`), `ComprobanteCompra`. Datos desde el **snapshot del documento** (nunca de las tablas vivas) + `configuracion.negocio`.
- Contenido: logo/nombre del negocio, tipo y número, fecha, cliente/proveedor, tabla de líneas (descripción, presentación, cantidad, precio, desc., total), descuento global, envío, total en COP, notas y leyenda "Documento interno — no es factura electrónica" (si `estado_fiscal` es nulo).
- `compartirPdf(blob, nombre)`: `navigator.canShare({files})` → `navigator.share({files, text})` (abre WhatsApp con el adjunto); fallback: descarga. Texto breve sugerido con resumen y total.
- La `confirmacion` va **sin consecutivo** (RF-DOC-01) y puede generarse offline; no lleva número.

## 8. (Eliminado) Parser de pedidos de WhatsApp

No se construye (D-006). El mensaje que arma la web es texto libre de un solo producto, sin cantidad, cliente ni número de pedido, y los socios registran cada pedido a mano después de confirmarlo por WhatsApp. Se conserva el número de sección para no romper referencias.

## 9. Autenticación y sesión (T-M2-01, nota «T-M2-01» de `DECISIONS.md`)
- Email + contraseña; **signups deshabilitados**; usuarios creados en el panel; ambos registrados en `miembros` por SQL de administrador. La pertenencia se comprueba por `miembros.user_id`.
- Sesión persistente. El cliente **no** cierra sesión ante errores de red ni de refresco offline, y un error de red, un 5xx o un fallo de permisos al consultar `miembros` nunca se trata como «no es miembro» (solo cero filas confirmadas lo es). Sin red, la app abre con el último usuario y la última pertenencia positiva recordados en `localStorage` (`camino.auth.usuario`, `camino.miembro.<id>`).
- `invalid_grant` estando online → pantalla de re-login que **conserva Dexie y la outbox** (la outbox es del dispositivo, no del token).
- Cerrar sesión usa `signOut({ scope: 'local' })` y **no** borra datos locales. El caché del servidor se limpia **al iniciar sesión con un usuario distinto** del recordado en `camino.auth.usuario`, antes del primer pull, con `limpiarCacheDeServidor` (T-M2-04): borra el caché y el cursor pero **conserva** la outbox, `adjuntos_locales`, `kv` y las filas `_pendiente` (regla 10). La advertencia por pendientes y la exportación al cerrar sesión (RF-AUTH-03) viven en `ui/pendientes/BotonCerrarSesion` (T-M2-06).
- Primer arranque requiere conexión para el login inicial y la carga inicial (catálogo, clientes, pedidos abiertos).

## 10. Estrategia de pruebas (TDD)

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Dominio | Vitest + fast-check | precios, escalones, totales, estados |
| **Paridad cliente↔servidor** | Vitest + PGlite | Propiedad: para pedidos aleatorios, `domain/totals` = totales de Postgres (±0: mismo redondeo; `apps/web/src/domain/paridad.test.ts`) |
| Base de datos | PGlite (`tests/db/`, una suite por área) | Reglas, triggers, `aplicar_ops`, `sync_pull`, RLS con roles simulados; cada suite carga las migraciones que necesita |
| Integración real | Supabase CLI local + `pg` (`npm run test:integration`) | **Concurrencia** (2 conexiones finalizando pedidos sobre el último stock), RLS por JWT real, PostgREST |
| Repos locales | Vitest + `fake-indexeddb` | outbox, escritor (red OK/caída/timeout/rechazo), puller, `_pendiente` |
| Componentes | Testing Library | formularios, Pendientes, banners |
| E2E | Playwright (Chromium + **WebKit**) + `context.setOffline` | E1–E15 de la spec |
| PWA | Lighthouse CI (instalable, offline) | manifest, SW |

**Integración real (T-M1-10, CAM-40).** `tests/integration/*.test.mjs`, corridas por `scripts/test-integration.mjs`; **no** entran en `npm run test:db` (que usa PGlite y corre en CI sin Docker) ni en el CI (necesitan Supabase local y varios GB de imágenes; nota T-M1-10 de `DECISIONS.md`). Requisito: `npm run db:start` y `npm run db:reset` (la CLI aplica todas las migraciones de `supabase/migrations/` al Postgres real). `tests/integration/entorno.mjs` es el arnés común (claves, usuarios y datos base). Las claves de desarrollo se leen de `supabase status -o json` en tiempo de ejecución; los usuarios (`socio-a@integracion.test`, `socio-b@integracion.test`, `no-miembro@integracion.test`) se crean con la API de administración de Auth y se reutilizan entre corridas. Las suites son repetibles sin reiniciar la base. Cada nombre de prueba cita su ID.

| Suite | Cubre |
|---|---|
| `concurrencia.test.mjs` | [E6] / RN-INV-03: dos conexiones `pg` reales finalizan pedidos sobre la última unidad. Escenarios: bloqueo observado en `pg_stat_activity`, 10 rondas simultáneas, 3 pedidos y PostgREST con dos JWT. Uno gana y el otro recibe «Stock insuficiente»; el stock nunca queda negativo; con stock para ambos, ninguno se bloquea de más |
| `rls.test.mjs` | RNF-SEC-02 / [E12]: miembro ve las mismas filas que el administrador en todas las tablas; no miembro autenticado ve 0 filas en todas las tablas y vistas, no inserta/edita/borra, `aplicar_ops` responde `NO_AUTORIZADO`; sin sesión (anon) recibe 401/403 |
| `privilegios.test.mjs` | RNF-SEC-03 / H-15 en Supabase real: privilegios por defecto del rol `postgres`, función nueva sin `EXECUTE` para `anon`, `ping()` y todas las funciones de `public` rechazadas para `anon` por PostgREST |
| `op_pedido_venta_posterior.test.mjs` | `cambiar_estado` concurrente sobre el mismo pedido |
| `op_orden_compra_posterior.test.mjs` | `recibir` y `pagar` concurrentes sobre la misma orden; `sync_pull` con recepciones, pagos y canceladas |
| `reembolsos.test.mjs` | Cobros y reembolsos concurrentes sobre el último saldo (RN-PAG-02/04) |
| `ops_extremo_a_extremo.test.mjs` | Ops 0007-0012 con JWT de miembro: `tercero.crear`, compra apertura e inmediata, gasto, adjunto, pedido, cobro, finalización, remisión, idempotencia, rechazo vs. revisión, `sync_pull` |

**E2E (T-M2-09, CAM-49).** `apps/web/e2e/*.spec.ts`, `npm run test:e2e` (nota T-M2-09 de `DECISIONS.md`). Playwright corre en la imagen oficial `mcr.microsoft.com/playwright` (servicio `e2e` de `docker-compose.yml`, versión igual a `@playwright/test`) contra Supabase local real, con la app construida en modo `e2e` y servida con `vite preview`; Chromium y WebKit a 360 px. No entra en `test:db` ni en CI. Hasta H3 no hay pantallas de captura: un gancho solo de prueba (`window.__camino_e2e`, existe solo en el build `e2e`; `bundle.test.ts` lo vigila) llama al escritor real.

| Suite | Cubre |
|---|---|
| `e1-sin-red.spec.ts` | Parte de [E1]: la app abre sin red desde el service worker; un gasto creado sin red queda en la outbox con `_pendiente` (⏳) y el indicador cuenta «1 pendiente»; al volver la red aparece el banner «1 sin subir» y no se envía nada solo (cero `aplicar_ops`); «Subir seleccionados» sube una vez, el pendiente desaparece y el gasto existe en el servidor. Falta, con las pantallas de H3, la compra completa con proveedor nuevo, recepción, pago y foto |

**Cobertura mínima:** `domain/` ≥ 90 %, `infra/sync/` ≥ 85 %, SQL: todo requisito RN con ≥ 1 prueba. Las pruebas de `tests/db/` deben pasar siempre, incluidas las previas.

## 11. CI/CD y entornos

- **Local:** `supabase start` (Docker) + `npm run dev`.
- **Producción:** un proyecto Supabase gratuito. (Opcional: segundo proyecto como *staging*; verificar el cupo del plan.)
- `ci.yml` (en cada PR y en cada push a `main` y `release/**`, D-017): `npm run test:db`, y en `apps/web` pruebas, `tsc --noEmit`, lint y build. La integración real y los E2E (T-M2-09) se corren en local (§10), no en CI. **Verde obligatorio para fusionar a `main`.**
- Despliegue del front: integración Git de Cloudflare Pages (rama `main`); variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- `db-push.yml`: **manual** (`workflow_dispatch`), solo desde `main`; exige el CI de ese commit en verde y la confirmación de un backup reciente. Usa los secrets `SUPABASE_ACCESS_TOKEN` y `SUPABASE_DB_PASSWORD` y la variable `SUPABASE_PROJECT_REF`. Los pasos del panel están en `docs/runbook.md` §6. El front se publica al fusionar y las migraciones se aplican después: cada migración debe seguir sirviendo al front anterior.
- Flujo de ramas: una rama por tarea, que se integra en `release/<hito>` sin PR; un solo PR por release (D-017). Mensajes de commit convencionales.

## 12. Operación en el plan gratuito

- **Backup** (`backup.yml`, diario): `pg_dump --format=custom --no-owner` contra la cadena de conexión (secret), **cifrado con `age`** (clave pública en secret `AGE_RECIPIENT`), subido como artefacto con retención 30 días; copia semanal opcional a Google Drive. Los objetos de **Storage** no están en `pg_dump`: script semanal que los descarga vía API.
- `restore-check.sh`: restaura el último dump en un Postgres local (Docker) y corre consultas de humo (conteos, `v_stock`, un `emitir_documento` de prueba en transacción con rollback). **Se ejecuta y se documenta antes de salir a producción** y luego trimestralmente.
- **Keep-alive** (`keepalive.yml`, diario): `POST /rest/v1/rpc/ping` con el JWT de un usuario de servicio (la anon key ya no puede ejecutar `ping()`, 0014; se define en T-M8-02). Verificar la política de pausa vigente.
- **Monitoreo de cuota:** pantalla de Ajustes → "Uso" (tamaño de BD vía RPC `uso_bd()` y conteo de adjuntos) con alerta al 70 % de 500 MB.
- Imágenes: comprimir a WebP (≤ ~150 KB, lado largo ≤ 1280 px) **en el cliente** antes de subir.

## 13. Decisiones técnicas que el agente debe verificar con documentación

Esta es la lista única de verificaciones (las menciones sueltas en otras secciones remiten aquí).

1. API actual de `vite-plugin-pwa` para el flujo `prompt` y `navigateFallback`.
2. Cómo pasar `AbortSignal` a `supabase.rpc(...)` en la versión vigente.
3. Políticas de Storage para bucket privado y URLs firmadas.
4. Soporte de `navigator.share` con archivos PDF en iOS Safari y Android Chrome actuales.
5. Comportamiento de almacenamiento y `storage.persist()` en iOS para PWA instaladas.
6. Límites y política de pausa del plan gratuito de Supabase y términos de Cloudflare Pages.
7. Disponibilidad de `pg_trgm` en Supabase y en PGlite (si falta en PGlite, probar la normalización sin trigramas y dejar la similitud como prueba de integración).
8. Flujo de `supabase db push` y `supabase start` en CI.

## 14. Seguridad (checklist de implementación)

- [ ] RLS activo en tablas **y** vistas con `security_invoker`.
- [ ] Ninguna función ejecutable por `anon` (sin excepciones; la prueba `funciones_sin_anon` recorre todas las migraciones).
- [ ] `service_role` ausente del cliente, del repo y de los logs.
- [ ] CSP probada (sin `unsafe-inline` si es viable; permitir solo el dominio de Supabase).
- [ ] Storage privado; sin URLs públicas.
- [ ] Scrub de PII en Sentry/registro de errores.
- [ ] Sesiones globales revocables (procedimiento escrito en `docs/runbook.md`).
- [ ] Dependencias auditadas (`npm audit`, Dependabot).
