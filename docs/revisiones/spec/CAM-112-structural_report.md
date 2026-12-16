# CAM-112 · Etapa 7: estructura del documento

Revisor: `egm-structural`. Alcance: `PLAN.md:194-222` y su encaje en §4.2 y §4.3, más SPEC, TASKS y DECISIONS (D-018). Sin bloqueantes: el bloque cabe en §4.3 y los contratos son coherentes entre los cuatro documentos. 5 Major y 6 Nit.

## Major

1. 🟡 **El bloque no usa el formato de sus vecinos** (PLAN 194). Los vecinos abren con «**Implementado en `000X_….sql` (T-…, CAM-…).**»; este mezcla título, tarea y estado. Propuesta: párrafo de contexto sin negrita de título y, tras cada JSON, «**Se implementa en `0018_ops_orden_compra.sql` (T-M1-19, CAM-112); aún no está hecha.**».
2. 🟡 **Las tres ops no se ubican con facilidad** (PLAN 196, 206, 215). El modo offline/online se escribe distinto en cada op. Propuesta: tabla de 3 filas al inicio (op, sin conexión sí/no, errores, cierra RN) y misma plantilla de viñetas: precondición de estado, validaciones, efecto, salida. Encabezados H4 solo si se aprueba como convención.
3. 🟡 **Encabezado y referencias de PLAN sin 0018:** versión/fecha/rango D- (línea 3), línea 67 («0001…0016»), título de §4.2 («estado a 2026-11-18»), línea 122 («T-M1-04..07»). Propuesta: v1.2, 2026-11-20, D-009 a D-018; actualizar las otras tres.
4. 🟡 **Enlace a pruebas inconsistente** (PLAN 222, TASKS 47). TASKS no cita prueba; las hermanas llevan «**Prueba primero:**». Dar también la ruta de integración y decir que está «por crear».
5. 🟡 **Términos distintos para lo mismo** («recepción posterior», «recibir un encargo», «pago posterior», «pagar una compra ya registrada»). Propuesta: glosario en D-018 («recepción posterior» = `orden_compra.recibir`, «pago posterior» = `orden_compra.pagar`) y título único «Operaciones posteriores de la orden de compra». SPEC 264: «una orden de compra ya registrada».

## Nit

6. La frase de idempotencia de cancelar repite la regla general (PLAN 129); dejar solo «ya cancelada con otro `op_id` → `E_ESTADO`».
7. Salidas con formato desigual: una viñeta «Salida:» propia y última en cada op.
8. Viñetas largas (202, 211, 219): separar «Estado», «Validaciones», «Efecto».
9. Citar D-018 en el bloque y apuntar D-018 a la subsección.
10. T-M5-02 dice «Cierra» lo mismo que T-M1-19: escribir «Cierra la parte de interfaz de …».
11. DECISIONS 142 («el pago posterior aún no tiene op propia»): añadir «(ahora `orden_compra.pagar`, D-018)».

## Lo que está bien

Ubicación entre `registrar` y `gasto.registrar`; orden recibir, pagar, cancelar según el ciclo de vida; nombres y modo coherentes entre SPEC, PLAN y TASKS; la fila de 0018 calza con las demás.
