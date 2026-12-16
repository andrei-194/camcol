# Zoom Out intermedio · `docs/spec/SPEC.md` · CAM-52 (Etapa 8)

Revisor `egm-zoom-out` con el informe de las etapas 5, 6 y 7 como contexto. `SPEC.md` no se editó entre las etapas. Sin Blocker.

## Veredicto de altura

La decisión de fondo sigue siendo la más simple y **no hay que recortar el alcance**: editar y borrar solo online, con `UPDATE` directo y RLS, como ya hace `catalogoApi.ts` (PLAN §2 principio 3, D-009). Una op `tercero.editar` añadiría contrato, migración, Zod, outbox y pruebas para algo que nunca se encola; un trigger de validación sería una migración nueva solo para dos usuarios de confianza. El borrado lógico sin bloqueo por pedidos es razonable.

El riesgo está en la reacción a la etapa 7: que la spec crezca con más requisitos, escenarios y quizá un trigger. Hay que recortar esa reacción.

## Clasificación de los diez Major de la etapa 7

**Necesarios, con una o dos líneas cada uno**
- **3 (lo abierto y los históricos):** el único con impacto operativo real. Una compra encolada offline cuyo proveedor el otro socio borró detiene la cola con `E_REF`. Regla mínima: «El borrado solo oculta; lo ya iniciado sigue funcionando y los detalles históricos leen al tercero aunque esté borrado». Documentar el `E_REF` como límite aceptado en §10.4. Solo `documentos.tercero` es snapshot (0001): corrige la frase «los pedidos conservan los datos del momento».
- **5 (excepción a `aplicar_ops`):** cambiar RF-SYN-01 a «toda escritura que admite offline», añadir la fila de §10.1 «Editar o borrar tercero | No | Requiere conexión» y corregir la línea 248. La mejor relación beneficio/costo.
- **4 (fallo del UPDATE):** tres mensajes y nada más: documento repetido, «Ya no está disponible» (cero filas) y sesión vencida. La mejora de fondo es de `catalogoApi`, no de la spec.
- **2 (documento), solo lo esencial:** unicidad por tipo y número de documento, y decir «número de documento» para no confundirlo con el PDF. Aceptar que sin tipo no choca, como en el alta.

**Reducir a una línea o a una decisión de «no hacer»**
- **1 (consentimiento y datos viejos):** sin trigger. El `UPDATE` envía solo las columnas que el usuario cambió y nunca `consentimiento_*` ni `lista_precio_id`. «Nunca sin rol» y «el consentimiento no se borra» son reglas de la app (el servidor solo impone la CHECK de rol de 0001). Un caso en E19.
- **8 (Ley 1581):** una limitación L9 en §13 (supresión definitiva por trámite manual en SQL). Sin revocación ni reconfirmación.
- **9 (alternativas y riesgos):** van en D-021, no en la spec: tres líneas con lo descartado y una de riesgo aceptado (gana el último que guarda).
- **10 (encabezado):** mecánico: versión 1.4, fecha 2026-12-01 y entrada del cambio.

**Sobreingeniería, no hacer**
- **6 (partir RF-TER-06 en 06/07/08 y E19 en E19a..d):** cuesta más de lo que aporta y renumera IDs que citan el código y las pruebas. Mantener un RF-TER-06 más corto, por comportamiento, y mover la mecánica a D-021 y PLAN §4.5.
- **7 (cobertura exhaustiva de E19):** cubrir solo lo de riesgo real (consentimiento, sin rol, offline); el resto se verifica en pruebas de componente con su ID. «Las mismas validaciones del alta» se resuelve citando `crear_tercero_desde_payload` (PLAN §4.3, 0007).

## Hallazgos nuevos de altura

- 🟡 **A. El cambio puede volverse un mini subproyecto.** RF-TER-06 ya tiene cuatro viñetas y E19 cuatro escenarios. Presupuesto: RF-TER-06 de máximo 6 líneas y E19 de cuatro escenarios más uno (consentimiento). Todo lo demás, a D-021 o PLAN.
- 🟡 **B. RF-TER-06 duplica RF-TER-01, RF-TER-05 y RN-DAT-01.** Referenciar sin repetir: «La edición aplica RF-TER-03/05 y RN-DAT-01».
- 🟡 **C. Mecánica de implementación dentro de un RF** («UPDATE directo con RLS», «sin op ni migración», «se pide un pull»). Es diseño: mover a D-021 y PLAN §4.5 y dejar el RF en comportamiento («solo con conexión, nunca se encola»).
- 🟢 No construir «deshacer» ni «restaurar» (el índice único excluye borrados y chocaría con un duplicado): decir «no se puede deshacer desde la app» y añadir «borrar tercero» a RNF-UX-03.
- 🟢 No usar un trigger «tipo 0011/0013/0015» por reflejo: esos cierran vías con riesgo financiero; un tercero no mueve dinero ni stock.
- 🟢 Reuso (de la tarea, no de la spec): exportar `ResultadoEscritura`, `aResultado` e `intentar` de `catalogoApi.ts` o crear `tercerosApi` con el mismo patrón.

## Conjunto mínimo de cambios a la spec (en este orden)

1. RF-SYN-01, §10.1 y §10.3: declarar la excepción y añadir la fila «Editar o borrar tercero | No»; corregir la línea 248.
2. RF-TER-06: reescribir corto y por comportamiento (solo con conexión y nunca se encola; aplica RF-TER-03/05 y RN-DAT-01 sin copiarlos; ⏳ no se edita ni se borra; borrar oculta de listas, búsquedas y selectores, pero lo ya iniciado y los históricos siguen funcionando y leen al tercero borrado).
3. Corregir «los pedidos conservan los datos del momento»: solo los documentos emitidos son snapshot.
4. E19: mantener los cuatro escenarios, añadir uno («editar el teléfono no cambia el consentimiento ni el rol») y citar RN-DAT-01, RNF-UX-03 y RF-TER-02. Sin E19a..d.
5. Mensajes: «número de documento»; tres textos concretos; unicidad por tipo y número.
6. §13: L9 (supresión definitiva manual) y una línea de concurrencia («gana el último que guarda»).
7. RNF-UX-03: «borrar tercero», sin deshacer desde la app.
8. Encabezado: versión 1.4, fecha 2026-12-01, y quitar «salvo `0001_core.sql`» si ya no aplica.
9. D-021: tres alternativas descartadas en una línea (op `tercero.editar`, trigger, archivar), el riesgo aceptado y las citas corregidas (PLAN §2 principio 3 y §4.5, RN-DOC-02).

**Fuera del conjunto mínimo:** partir RF-TER-06 en tres, E19a..d, trigger `BEFORE UPDATE`, op `tercero.editar`, restaurar y revocación de consentimiento. Si los socios quieren el trigger, que sea una decisión explícita y registrada en DECISIONS.

## Resumen

0 Blocker, 3 Major nuevos (A, B y C, de proporción y altura), 3 Nit. De los diez Major de la etapa 7: 4 necesarios (2 en su parte esencial, 3, 4 y 5), 4 bastan con una línea (1, 8, 9 y 10) y 2 son sobreingeniería en su forma completa (6 y 7).
