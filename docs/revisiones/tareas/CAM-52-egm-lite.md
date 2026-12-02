# Revisión EGM-lite · CAM-52 · Editar y borrar terceros solo con conexión (T-M3-03)

Rama `CAM-52-editar-borrar-terceros`, base `release/h3-operacion`. Revisor goldfish con contexto limpio sobre el diff de código `release/h3-operacion...HEAD`. La spec pasó antes `egm-review` (informes en `docs/revisiones/spec/CAM-52-*`: 0 Blocker, 10 Major cerrados en `279089a`).

Resultado: 0 P0, 0 P1, 4 P2 y 5 P3.

## Arreglados (prueba en rojo primero, `en rojo` y luego el arreglo)

- [P2] La pantalla confiaba en el pull y `actualizar()` no avisa si falla: una edición A→B podía mostrar A y responder «No hay cambios» al volver a A; un borrado seguía en la lista. Ahora, tras el `UPDATE` aceptado, el cambio se aplica a la fila local (`parcheLocal`, con roles recalculados) y el pull solo reconcilia.
- [P2] «Guardando…» quedaba bloqueado mientras duraba el pull y se navegaba tras desmontar. El pull ya no se espera y no se navega si el componente se desmontó.
- [P2] El detalle no se actualizaba tras «Ya no está disponible»: ahora sigue a Dexie con `liveQuery`.
- [P2] Cobertura: doble envío real (con `submit`) de editar y de borrar; borrar sin conexión al confirmar; sesión al borrar; latitud y longitud; solo el tipo de documento; vaciar el documento; `productos_ofrecidos`; la concesión del consentimiento por el API real.
- [P3] `columnasSeguras` era lista negra: ahora lista blanca de columnas editables.
- [P3] Con todos los terceros borrados la lista decía «Sin resultados»: ahora cuenta solo los vivos.

## Contestados

- [P3] `productos_ofrecidos` no se limpia al quitar el rol proveedor: intencional (editar no destruye datos); anotado en D-021.
- [P3] `validarForm` completo en edición bloquea otros cambios si el teléfono legado es inválido: es lo que pide RF-TER-06 («reglas del alta») y se corrige en el mismo formulario.
- [P3] El aviso «Cambios guardados» reaparece al recargar o volver atrás: comportamiento normal del `state` de navegación, impacto bajo.

## Pruebas

Suite completa 775 de 775; tipos, lint y build en verde. Pendiente de verificar en el teléfono a 360 px: editar, borrar con confirmación, «Requiere conexión», tercero ⏳, documento repetido y «Ya no está disponible» con dos celulares.
