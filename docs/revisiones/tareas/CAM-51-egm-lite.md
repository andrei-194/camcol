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

## Pruebas

`terceros.test` 43 de 43. Suite completa 716 de 717; tipos, lint y build en verde.
La falla es `gastos.test.tsx` («el total del mes no cuenta el mes anterior, también en enero»), ajena a CAM-51: usa la fecha real y en diciembre cuenta como del mes la fecha que arma para enero. Pendiente de decisión.
Pendiente de verificar en el teléfono a 360 px: duplicado de proveedor y de cliente, con y sin señal.
