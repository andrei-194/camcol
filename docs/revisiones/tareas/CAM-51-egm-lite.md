# Revisión EGM-lite · CAM-51 · Decidir un posible duplicado al crear un tercero (T-M3-02)

Rama `CAM-51-duplicados-terceros`, base `release/h3-operacion`. Revisor goldfish con contexto limpio sobre el diff `release/h3-operacion...HEAD`. Sin cambios de spec ni de plan. El revisor no leyó SPEC ni PLAN; el agente verificó los hallazgos 1 y 2 en el código.

Resultado: 1 P1, 3 P2, 1 P3. Sin Blocker.

## Arreglados (prueba en rojo primero, `8facdf6`; arreglo `faeeb1a`)

- [P1] Proveedor con foto y «Usar a …»: la foto se guardaba con el id provisional, que se borra al usar al existente, y su vínculo quedaba huérfano. Ahora, en revisión, la foto espera la decisión: se guarda con «Crear de todos modos» y, con «Usar a …», se avisa que no se guardó. El aviso previo lo dice.
- [P2] `no_aplicado` (401 o 5xx) se mostraba como «sin conexión»: ahora tiene su propio aviso; la decisión sigue pendiente.
- [P2] Cliente con respuesta perdida: el mensaje decía «no se guardó nada»; ahora pide revisar la lista antes de reintentar.
- [P2] Ramas de `decidir` sin prueba: revisión repetida (proveedor y cliente), `no_aplicado`, respuesta perdida, foto con fallo, foto en proveedor.

## Contestado

- [P3] Bloque `catch` duplicado entre `guardar` y `decidir`: son tres líneas y el mensaje de cada rama diverge a propósito.

## Ronda 2 (goldfish sobre `674cd19..HEAD`)

Arreglados con prueba en rojo primero:

- [P1] «Crear de todos modos» con foto, sin señal o con 401: la op quedaba en la cola con `crear_igual` y la foto no se guardaba. Ahora se guarda con su op.
- [P2] Tras perderse la respuesta del cliente, la pantalla decía «No se guardó nada» y «No se pudo confirmar» a la vez (la aserción con `$` nunca coincidía). Ahora dice «Puede que ya se haya creado».
- [P2] Cliente aplicado con foto fallida mostraba «Guardado… Pendientes»: ahora `aplicado` con nota.
- [P3] «Crear otro» no limpiaba el aviso anterior.

## Ronda 3 (goldfish sobre los cambios de la ronda 2)

- [P2] «Puede que ya se haya creado» salía también sin señal, cuando la op nunca se envió. Arreglado con prueba en rojo: sin señal (`navigator.onLine`) dice «Requiere conexión… no se guardó nada». No hubo cuarta ronda: sin Blocker ni Major.
- Verificado sin defecto: la foto no se guarda dos veces, «Descartar» en Pendientes borra también la foto, y tras «sigue» no se puede cambiar la resolución.

## Fuera de CAM-51

`gastos.test.tsx` (total del mes en enero) dependía de la fecha real y fallaba en diciembre. Ahora usa fecha fija (`vi.useFakeTimers` solo de `Date`).

## Pruebas

`terceros.test` 46 de 46. Suite completa 720 de 720; tipos, lint y build en verde. Cada arreglo se vio fallar antes (rojo en commit aparte).
Pendiente de verificar en el teléfono a 360 px: duplicado de proveedor y de cliente, con y sin señal.
