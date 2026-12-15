# egm-lite · Plan MVP (rama `docs-plan-mvp`)

Fecha: 2026-12-14. Diff contra `origin/release/h3-operacion` (commit 5d4f6d9; `AGENTS.md`, `DECISIONS.md`, `roadmap.md`, `TASKS.md`). Revisor con contexto limpio. Resultado: **7 hallazgos (4 P1, 2 P2, 1 P3)**; 7 a corregir, ninguno contestado. Estado: **los 7 corregidos** (aprobado el 2026-12-14); las correcciones no se volvieron a revisar.

| # | Prio | Hallazgo | Corrección propuesta |
|---|---|---|---|
| 1 | P1 | Ningún paso lleva `release/mvp` a `main`, pero Cloudflare despliega `main` (`PLAN.md` §11) y los workflows programados solo corren desde ella; la ola 2 no tiene release y el UAT quedaría antes de publicar el código que prueba. | Ola 2 en `release/despliegue` con su PR. Ola 3 en este orden: código, PR `release/mvp` → `main`, `db-push`, backup y restauración, UAT, carga real. |
| 2 | P1 | CAM-82 (ola 2) carga catálogo y configuración en producción antes del backup: contradice la regla 14, la nota T-M3-04 y `PLAN.md` §11 (`db-push` requiere backup). | En la ola 2, CAM-82 sin catálogo ni configuración real; pasan a la ola 3 tras CAM-75. Anotar en D-031 la excepción del primer `db push` a una base vacía. |
| 3 | P1 | El control es circular (el inventario inicial ya es dato real) y el UAT deja datos de prueba que no se pueden borrar (append-only, candados). | UAT en un segundo proyecto de Supabase de ensayo (verificar cupo); si no hay cupo, reiniciar la base antes de la carga real. Orden: backup restaurado → UAT → inventario inicial y datos reales. |
| 4 | P1 | El recorte contradice `SPEC.md` (§3.1 y cambio 1.3) y `AGENTS.md`; D-031 no lista todos los aplazados y el resto de CAM-78 no queda en ninguna ola. | Sin cambiar la spec: v1.1 sigue siendo parte del MVP de la spec, entregada después de salir. Listar en D-031 todos los aplazados con sus IDs, añadir el resto de CAM-78 a la ola 4 y anotar que un reembolso se hace a mano y se registra con CAM-98. |
| 5 | P2 | El checklist UAT no se puede seguir: pide un ajuste (solo con conexión) en modo avión, stock «estimado» y «tiempo real», retirados por D-009. | Paso «1b» con conexión (inventario inicial y ajuste); paso 3 con «datos al …»; paso 5 tras pulsar «Actualizar». |
| 6 | P2 | CAM-113 está en el plan pero no tiene tarea en `TASKS.md`. | Añadir T-M5-07 con enlace y la condición: spec, plan y `egm-review` antes de implementar. |
| 7 | P3 | Los hitos quedan descritos de dos formas (`AGENTS.md`, `TASKS.md`, roadmap). | `AGENTS.md`: hasta salir, olas 1 a 4; ajustar la frase de hitos en `TASKS.md` y roadmap. |
