# Revisión EGM-lite · CAM-56 · Nuevo pedido, solo con conexión (T-M4-02)

Rama `CAM-56-nuevo-pedido`, base `release/h3-operacion`. Revisor goldfish con contexto limpio sobre el diff `release/h3-operacion...HEAD`. Sin cambios de spec ni de plan (D-022), por eso no hubo `egm-review`.

Resultado: 0 P0, 1 P1, 2 P2, 6 P3.

## Arreglados (prueba en rojo primero, `1327527`)

- [P1] Un timeout podía duplicar el pedido: el servidor aplicaba, la respuesta se perdía, la pantalla decía «no se guardó nada» y el reintento generaba ids y `op_id` nuevos. Ahora un intento (misma firma del formulario) conserva `op_id`, ids y hora, y el servidor responde `ya_aplicada`; un cambio del formulario es un intento nuevo. Nuevo `opId` opcional en `OpNueva`. El aviso dice «puede que el pedido ya se haya creado».
- [P2] Fila local incompleta: sin `fecha` (Dexie la indexa), con precios de la vista previa tras un `PRECIO_CAMBIO` y sin el cliente nuevo. Ahora lleva `fecha`, los precios vigentes y el cliente se guarda en `terceros`. Sin `updated_at`, para que el pull la sobrescriba.
- [P2] Elegir o cambiar de cliente borraba la dirección escrita: solo precarga si el campo está vacío.
- [P3] Dos caminos para la resolución del duplicado: queda `conResolucion`, probada.
- [P3] Errores por línea con índices viejos tras «Quitar» y foco que no se movía a «Agrega al menos un artículo».
- [P3] Un cliente que desaparece por un pull en segundo plano se enviaba con su id viejo: ahora avisa «Ese cliente ya no está disponible».
- [P3] Cobertura: 401 más estricto, `decidir` con red y con rechazo, «Volver al pedido», resultado sin `pedido_id`, cantidad con miles o coma, descuento igual al subtotal, fecha inválida, escalón desde la pantalla y escalón con descuento.

## Contestados

- [P3] «Agregar» sobre una cantidad inválida la vuelve a 1: es una recuperación razonable y no pierde nada válido.
- [P3] Un artículo cuyo único precio empieza en una cantidad mínima mayor que 1 aparece «Sin precio»: es una regla de catálogo (debe haber precio para 1 unidad); anotado en D-022.

## Límite conocido

Con un 401 el escritor lanza el mismo `RequiereConexionError` y el aviso dice «Requiere conexión». Distinguir la sesión vencida exige tocar el escritor (afecta también a los clientes, D-020); anotado en D-022.

## Pruebas

Suite completa 839 de 839; tipos, lint y build en verde. Pendiente de verificar en el teléfono a 360 px: pedido típico en ≤ 6 toques y < 60 s, precio por lista del cliente, cliente nuevo con consentimiento y duplicado, aviso de stock, y «Requiere conexión» sin señal.
