# Prueba de comprensión · `docs/spec/SPEC.md` · CAM-52 (Etapa 6)

Revisor `egm-comprehension` con contexto limpio, sobre las líneas 1 a 401 de `SPEC.md`. Informe copiado del resultado completo del revisor.

## What this proposes

El documento es la especificación funcional (v1.1, con cambios 1.2 y 1.3) de una PWA móvil para dos socios de Camino Col. La PWA sirve para registrar pedidos de venta (recibido, confirmado, finalizado, y luego devuelto o cancelado), compras a proveedores (incluso sin señal), inventario por movimientos, cobros, reembolsos y gastos. También genera documentos internos en PDF y un dashboard. Casi todo exige conexión. Solo tres cosas funcionan offline: compra, proveedor nuevo y gasto. Esas se guardan como "pendientes" y solo se suben cuando el usuario lo decide.

RF-TER-06 propone que editar y borrar terceros (clientes o proveedores) sea solo online. Se hace con un `UPDATE` directo protegido por RLS, sin op ni migración, y nunca se encola. Editar permite cambiar casi todos los campos con las validaciones del alta. Un tercero no puede quedarse sin rol. Para ser cliente exige consentimiento. El consentimiento ya dado y su fecha no se borran. Un documento duplicado se rechaza. Borrar pone `deleted_at`, pide confirmación, no depende de que haya pedidos y oculta al tercero de listas, búsquedas y selectores. Los documentos y pedidos conservan los datos "del momento". Un tercero con ⏳ no se toca hasta subirlo. Offline, las acciones dicen «Requiere conexión». Tras guardar se hace un pull. E19 lo verifica con cuatro casos: editar teléfono, documento repetido, borrar con pedidos y offline.

## How the existing system works, per this document

Toda escritura debería pasar por una sola ruta, `aplicar_ops`, con `op_id` idempotente (RF-SYN-01). El servidor aplica las reglas: precio, totales, stock con bloqueo de fila, consecutivos sin huecos y topes de pago. El stock nunca se edita. Es la suma de `movimientos_inventario`, y el pedido de venta descuenta stock solo al finalizar con pago completo. El cliente guarda en IndexedDB los datos para leer sin conexión. Se actualiza con pull automático o manual. La escritura offline va a una outbox y se sube solo con "Subir seleccionados", en orden y deteniéndose ante conflictos. Según RF-SYN-01, RF-SYN-02 y §10.3, el único caso offline de terceros es `tercero.crear`. El catálogo (RF-CAT-01) se edita con `UPDATE` directo y RLS, que es el precedente que RF-TER-06 invoca. Esto contradice la "única ruta" de RF-SYN-01 (hallazgo 1).

## Hallazgos priorizados

### Blockers

1. **RF-SYN-01 vs RF-TER-06 y RF-CAT-01** (líneas 100, 109, 166, 175). RF-SYN-01 dice que «toda escritura pasa por una sola ruta» (`aplicar_ops`); RF-TER-06 y RF-CAT-01 usan `UPDATE` directo. RF-SYN-02 y D10 dicen que «lo demás» muestra «Requiere conexión» sin decir por qué ruta va. La excepción para ediciones de maestros no está declarada donde se define la regla; quien implemente RF-SYN-01 al pie de la letra construiría una op `tercero.editar` que no existe en §10.3. Hace falta una excepción explícita en RF-SYN-01 o una lista de las escrituras que no usan ops.
2. **RF-TER-06 y «los datos del momento»** (líneas 102, 383). RF-DOC-02 da snapshot a los documentos, pero a PV y OC no se les dice que guarden snapshot del tercero (§6 los modela sin copia de nombre o teléfono). Si el pedido solo guarda el id, «conserva su nombre» depende de que las consultas incluyan terceros con `deleted_at`, y eso no está dicho. Tampoco queda claro qué pasa con un tercero **editado**: ¿el pedido viejo muestra el nombre nuevo o el anterior? Hay que decir si el pedido copia o hace join, y qué muestra el detalle cuando el tercero está borrado.
3. **D-009 y el «CRUD» de RF-TER-01** (líneas 95, 100, 69). RF-TER-06 es coherente con D10, pero no trata la ventana intermedia: un proveedor ⏳ que queda en `revision` o `error` no se puede editar ni borrar. RF-SYN-04 dice «se descarta y se rehace», sin enlazarlo a RF-TER-06. Falta decir si descartar un tercero ⏳ cuenta como borrado y qué pasa con una OC pendiente que lo referencia.

### Majors

4. **RN-DAT-01 y RF-TER-06** (líneas 101, 229). RN-DAT-01 no dice si el consentimiento es obligatorio ni cuándo se aplica. Falta decidir qué pasa al quitar el rol cliente a un tercero con consentimiento y al volver a ponérselo (la Ley 1581 puede exigir reconfirmar; no hay forma de revocar). El borrado lógico deja los datos personales en la base: si un cliente pide eliminarlos no hay camino; conviene declararlo limitación aceptada (§13) o definir uno. La exportación de pendientes (RF-SYN-10, RF-AUTH-03) puede incluir un cliente nuevo frente a la prohibición de compartir la base de clientes.
5. **RNF-UX-03 y borrar un tercero** (líneas 102, 325). RNF-UX-03 es una lista cerrada (finalizar, anular, devolver, descartar pendiente) y no incluye borrar tercero. El borrado es «lógico» pero sin pantalla de restaurar es irreversible para el usuario. Añadir «borrar tercero» y definir qué muestra la confirmación (p. ej. cuántos pedidos tiene). «Editar» parece no necesitar confirmación.
6. **E19 cubre menos que RF-TER-06** (línea 383). No prueba: tercero sin roles, quitar el rol cliente sin consentimiento, consentimiento intacto tras editar, tercero ⏳, desaparición del borrado de las **búsquedas**, ni el pull posterior. «Dado el teléfono sin conexión» es ambiguo. No dice quién pide el pull (RF-SYN-08: automático solo al abrir o volver a primer plano).
7. **Borrado y documentos duplicados** (línea 101). No dice si la comparación incluye terceros borrados ni si compara tipo y número o solo número. RF-TER-04 avisa antes de guardar; RF-TER-06 rechaza duro, sin «crear igual» al editar. Teléfono y nombre duplicados no se mencionan al editar.
8. **Encabezado** (líneas 3-7). Versión 1.1 con cambios 1.2 y 1.3 listados, sin entrada para RF-TER-06 / D-021. «Sin migración» presupone que `deleted_at` y las columnas de consentimiento ya existen en `terceros`; §6 no lo muestra.
9. **PV «también offline»** (línea 248). §9.1 dice que `recibido` nace «también offline»; RF-VEN-08, D-009 y §10.1 dicen que crear PV es solo online.
10. **Referencias externas sin definir** (varios). La SPEC cita D-002 a D-021, H-08, T-M1-xx, L6, «candado de 0011», PLAN §3, §4.3 y §12, que viven en otros archivos. D-009 y D10 son la misma decisión con dos esquemas de numeración sin explicar. D-021 está en `DECISIONS.md` pero no en el documento.
11. **RN-VEN-02 y la máquina de estados** (líneas 204, 237-239). El diagrama no dibuja `devuelto` como final y E11 omite el reembolso. No está dicho el orden interno de «Registrar cobro y finalizar» frente a RN-PAG-02 y RN-VEN-05, ni si se puede cobrar en `recibido`.
12. **Offline de compras: recibir y pagar** (líneas 127-129, 267-268). Una OC creada en otro dispositivo no está en la cola; no se dice si existe caché de OC en el teléfono. RF-COM-01 y §9.2 incluyen `borrador` y RF-COM-02 crea la OC directamente en `pedida`. RN-INV-05 dice que las entradas son conmutativas, pero el costo promedio (RN-COS-01) depende del orden.

### Nits

13. Encabezado: «Cambio 1.1» antes de 1.2 y 1.3 con versión 1.1 (línea 3-4).
14. Glosario: faltan `miembros`, RLS, `pull`, `revisión`, `ops`, y los códigos `E_SOBREPAGO`, `E_ESTADO`, `DATOS_INVALIDOS`; términos locales (vereda, Nequi/Daviplata).
15. Cuentas por pagar: §6 lista `v_cuentas_por_pagar`, RF-PAG-02 dice que no hay cuentas por pagar y RN-COM-04 dice que no la genera (se explica por D13).
16. Escenarios E16-E18 aparecen antes de E12-E15 y E19.
17. L8 aparece antes que L5-L7 (líneas 394-397).
18. RF-DSH-01/03: no se define si «semana» es lunes a domingo ni cuándo cambia de periodo.
19. S5 dice que el pull «puede ser automático»; RF-SYN-08 lo fija automático.
20. Clientes «anónimos de mostrador» (línea 99): la excepción mencionada no está contemplada en el MVP; es ruido.
21. RF-AUTH-02 / RF-OPS-02 (líneas 91, 179): no dice qué pasa con un `UPDATE` directo de RF-TER-06 con el token vencido.
