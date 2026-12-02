# Goldfish Review Report

**Target:** `docs/spec/SPEC.md` (líneas 1-401). Etapa 5 (Initial Zoom Out) de egm-review. Cambio que motiva la revisión: commit f59cede (RF-TER-06, E19, D-021).

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |
| `egm-inventive-catalyst` | completed |

Sin Blocker. 5 Major y 7 Nit tras deduplicar.

## Prioritized Findings (Blockers -> Major -> Nits)

### M1. «Los pedidos conservan los datos del momento» es falso para la edición - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** §7.2 RF-TER-06 (línea 102); E19 (línea 383); D-021
* **Discrepancy Description**: Solo `documentos.tercero` es snapshot (0001: ~656, 709-738). `pedidos_venta` y `ordenes_compra` guardan `cliente_id`/`proveedor_id` y el nombre sale por join con el tercero actual. Escenario: se edita el nombre o la dirección de «Doña Rosa» tras un pedido finalizado; el detalle, «Por reembolsar» y el dashboard muestran el dato nuevo, mientras la remisión ya emitida conserva el viejo. Además el snapshot se toma en `emitir_documento`, no al crear el pedido, así que una remisión o reemisión posterior a la edición usa los datos nuevos. E19 («sus pedidos conservan su nombre») solo se cumple tras borrar, porque la fila sigue existiendo. La spec tampoco exige que las pantallas históricas resuelvan terceros borrados (D-021 filtra los borrados en listas y selectores, pero el detalle de pedido y las compras necesitan la regla contraria).
* **Rationale & Recommendation**: Reescribir como «la fila sigue existiendo y las vistas históricas la leen aunque esté borrada; los documentos emitidos conservan su snapshot». Añadir a E19 un caso de edición con pedido existente. Congelar el nombre en el pedido sería una decisión nueva con migración, y no se recomienda por KISS.

### M2. Las reglas de consentimiento y validación no las impone el servidor - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 «Editar» (líneas 100-101); D-021 («sin migración»); PLAN §2 principio 1 y §4.5
* **Discrepancy Description**: El alta valida en `crear_tercero_desde_payload` (0007). Un UPDATE directo lo salta. En 0001 solo existe `check (es_cliente or es_proveedor)`. Nada en el servidor cubre: cliente exige `consentimiento_datos`; consentimiento y fecha no se borran; teléfono de 7 a 15 dígitos; nombre no vacío. Escenario: un proveedor pasa a ser también cliente, o una app desactualizada o llamada PostgREST pone `consentimiento_datos=false`; RN-DAT-01 se viola sin error. PLAN §4.5 dice que «los triggers de 0001 son la autoridad» y aquí no lo son. La spec lo presenta como DEBE sin dueño.
* **Rationale & Recommendation**: Decidir y escribirlo. Opción A: trigger BEFORE UPDATE en `terceros` (migración nueva, unas 10 líneas, mismo enfoque que 0011/0013/0015), con prueba PGlite; ideal que el alta reutilice el mismo check. Opción B: aceptar que es solo de cliente (dos socios de confianza), bajar el DEBE y registrarlo como limitación. Con A se corrige la falsa economía de «sin op ni migración».

### M3. Qué pasa con lo abierto o en vuelo cuando se borra un tercero o se le quita un rol - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 «Borrar» (línea 102); §10; RF-SYN-07; RN-COM-04
* **Discrepancy Description**: D-021 descartó bloquear por pedidos abiertos pero la spec no dice qué sigue. (a) Proveedor borrado y compra encolada: el socio B, sin señal, registra una compra con el proveedor de su caché; al subir, `orden_compra.registrar` falla con `E_REF` y por RF-SYN-07 la cola se detiene (E1 atascado). (b) PV `confirmado` de un cliente borrado: `emitir_documento` no filtra `deleted_at`, así que se cobra y finaliza con un cliente que ya no sale en listas. (c) OC `encargo` en `pedida` de un proveedor borrado. (d) Borrar el proveedor genérico «Inventario inicial» (RN-COM-04) o el habitual de un artículo. (e) Quitar el rol `es_cliente`/`es_proveedor` a quien ya tiene pedidos u órdenes: «nunca sin rol» no lo cubre.
* **Rationale & Recommendation**: Mínimo: una línea «el borrado solo oculta; lo ya iniciado sigue funcionando y no se bloquea nada», más qué hace una op encolada con `E_REF` por proveedor borrado (ofrecer «usar existente / reactivar» por el camino de `revision`, o documentarlo como límite en §10.4 con una prueba). Opcional: aviso no bloqueante «tiene N pedidos abiertos» y proteger «Inventario inicial».

### M4. Borrado lógico no es supresión de datos personales (Ley 1581) - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 (líneas 101-102); RN-DAT-01; PLAN §4.4 (línea ~337); §13
* **Discrepancy Description**: «Borrar» deja todos los datos personales y el consentimiento en la base, y `sync_pull` sigue enviando las filas con `deleted_at` a los teléfonos. No hay revocación ni camino de supresión para un titular que lo pida.
* **Rationale & Recommendation**: Declarar en §13 una limitación nueva (L9): la supresión definitiva es un trámite manual (SQL) en el MVP, mismo criterio que RN-PAG-05. Considerar renombrar la acción a «Archivar»/«Dar de baja» (ver N1 sobre reversibilidad).

### M5. E19 y §14 no cubren las obligaciones de RF-TER-06 - Severity: Major
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** E19 (líneas 382-383); §14 (línea 401)
* **Discrepancy Description**: E19 cubre cuatro caminos felices. Ninguna prueba cita: nunca sin rol; cliente exige consentimiento y este no se borra (RN-DAT-01); cancelar la confirmación (RNF-UX-03); ⏳ sin subir no se edita ni se borra; búsqueda (RF-TER-02) excluye borrados; pull posterior; cambio de roles. E19 tampoco cita RN-DAT-01 ni RNF-UX-03. Con la regla de AGENTS.md («un requisito sin prueba no está terminado») la trazabilidad queda incompleta.
* **Rationale & Recommendation**: Dividir en E19a (editar) y E19b (borrar), o ampliar E19 con sub-IDs, y citar RN-DAT-01, RNF-UX-03 y RF-TER-02 en §14. Incluir el caso de edición con pedido existente (M1) y la prueba de BD de M2 si se acepta.

### N1. «Borrar tercero» sin deshacer y fuera de RNF-UX-03 - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 (línea 102); RNF-UX-03 (línea 325)
* **Discrepancy Description**: La lista cerrada de RNF-UX-03 («finalizar, anular, devolver, descartar pendiente») no incluye borrar tercero, aunque RF-TER-06 depende de ella. La acción es irreversible desde la app. El índice único de documento excluye borrados (0001:96-98), así que se puede crear otro tercero con el mismo documento y un eventual «restaurar» chocaría con `23505`.
* **Rationale & Recommendation**: Añadir «borrar tercero» a RNF-UX-03 y decir que es irreversible desde la app. Alternativa barata: botón «Deshacer» tras borrar (`deleted_at = null`, mismo camino), definiendo el choque de documento.

### N2. Citas incorrectas de PLAN y RN-DOC - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 (línea 100); D-021
* **Discrepancy Description**: «PLAN §3 y §5» apuntan a estructura del repo y cliente de sync. La regla de UPDATE directo está en PLAN §2 principio 3 y §4.5. D-021 cita RN-DOC-01 (consecutivos) como razón de inmutabilidad; debe ser RN-DOC-02 / RF-DOC-02 (snapshot).
* **Rationale & Recommendation**: Corregir ambas citas por trazabilidad §14.

### N3. Edición y duplicados (RF-TER-04) sin decidir - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 (línea 101); RF-TER-04
* **Discrepancy Description**: El aviso de duplicados por teléfono o nombre aplica al crear. Cambiar el teléfono de A a uno que ya tiene B pasa sin aviso; solo choca el documento (`23505`).
* **Rationale & Recommendation**: Escribir «no se revisa en edición» o «se avisa».

### N4. Concurrencia entre dos socios sin declarar - Severity: Nit
* **Reviewer Lens:** `egm-inventive-catalyst`
* **Affected Scope:** RF-TER-06 (línea 104)
* **Discrepancy Description**: Con cachés distintos, el último guardado gana y borra el cambio del otro sin aviso.
* **Rationale & Recommendation**: Barato: `update … .eq('updated_at', <visto>)` y con 0 filas «Cambió mientras editabas; recarga». O declararlo como limitación.

### N5. Cabecera desactualizada - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** líneas 1-8
* **Discrepancy Description**: La versión sigue en 1.1 aunque se describen cambios 1.2 y 1.3; RF-TER-06 no figura como cambio 1.4 (D-021). La frase «salvo la migración 0001» parece obsoleta (PLAN va por 0018).
* **Rationale & Recommendation**: Añadir entrada 1.4 y actualizar versión y frase.

### N6. Texto hermano en contradicción con D-009 y con el patrón de escritura - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
* **Affected Scope:** línea 248; líneas 131 (RF-CAT-04, RF-VEN-02); RF-TER-01/02; RF-SYN-01; §10.1
* **Discrepancy Description**: Línea 248: «`recibido` nace de la creación del pedido (también offline)» contradice RF-VEN-08, §10.1 y D-009. RF-CAT-04 y RF-VEN-02 aún hablan de pedidos offline y caché local. RF-TER-01 dice «CRUD» y RF-TER-02 no dice que la búsqueda excluye `deleted_at`. RF-SYN-01 dice «toda escritura pasa por `aplicar_ops`», lo que contradice D-021, el catálogo y PLAN §2 principio 3. §10.1 no tiene fila propia para editar o borrar tercero (depende de «Editar maestros»).
* **Rationale & Recommendation**: Alinear en el mismo pase: RF-SYN-01 «toda escritura que admite offline»; añadir fila «Editar o borrar un tercero | No | Requiere conexión»; actualizar RF-TER-01/02.

### N7. Reuso en `catalogoApi.ts` (detalle de implementación, no va a la spec) - Severity: Nit
* **Reviewer Lens:** `egm-zoom-out`
* **Affected Scope:** `apps/web/src/application/catalogo/catalogoApi.ts`
* **Discrepancy Description**: `ResultadoEscritura`, `aResultado` e `intentar` no están exportados y `asignarListaCliente` ya hace UPDATE sobre `terceros`. El mapa `MENSAJES` dice «nombre o código» para `23505`, pero RF-TER-06 exige mensaje claro de documento. El UPDATE debe enviar solo las columnas editadas para no pisar `lista_precio_id`.
* **Rationale & Recommendation**: Exportar el helper en lugar de copiarlo y añadir un mensaje propio de documento. Va al plan o a la tarea.

## Lo que está bien
* Solo online y UPDATE directo es coherente con D-009 y con el patrón de `catalogoApi.ts`; no encolar es coherente con RF-SYN-04.
* El pull ya propaga `deleted_at`, `set_updated_at` cubre el UPDATE directo y el puller LWW no pisa filas ⏳; no hace falta infraestructura nueva.
* No bloquear el borrado por pedidos abiertos es razonable y KISS; falta declarar sus bordes (M1, M3), no revertirlo.
