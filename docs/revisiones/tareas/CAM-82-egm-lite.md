# CAM-82 · revisión `egm-lite` del despliegue · 2026-12-16

Revisor con contexto limpio sobre `origin/release/despliegue` (`27106ee`)..`d49d0ba`. Sin P0. Los nueve hallazgos se corrigieron; ninguno se descartó.

| # | Prioridad | Hallazgo | Corrección |
|---|---|---|---|
| 1 | P1 | Los secrets estaban en el `env` del trabajo: visibles en `npm ci` y en las acciones | Solo en `link`, `--dry-run` y `db push` |
| 2 | P2 | La prueba seguía en verde sin las comprobaciones de CI y backup | Exige cada `test … exit 1` y los trabajos en `ci.yml` |
| 3 | P2 | Sin orden entre el front y las migraciones | Runbook §6.2 y `PLAN.md` §11 |
| 4 | P2 | La comprobación del registro desactivado no se podía ejecutar | Comando y respuesta esperada en runbook §6.5 |
| 5 | P2 | El `--dry-run` parecía una aprobación | Runbook §6.2: se revisa en el PR |
| 6 | P2 (el revisor: P3) | `v_por_reembolsar` sin `grant` explícito (anterior a esta tarea, de 0017) | Migración `0022` y `tests/db/privilegios_lectura.test.mjs` |
| 7 | P3 | Solo se miraba la primera ejecución del CI | Al menos una y todas en verde |
| 8 | P3 | Desde otra rama el trabajo se omitía sin fallar | Falla con mensaje |
| 9 | P3 | Contraseñas de los socios sin exigencia | Runbook §6.3 |

`npm run test:db`: 26 suites, 0 con fallas. Nada se ha probado contra un proyecto Supabase ni Cloudflare reales.
