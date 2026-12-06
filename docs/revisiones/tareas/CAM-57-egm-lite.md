# Revisión egm-lite · CAM-57 · Lista de pedidos de venta

Diff revisado: `release/h3-operacion..CAM-57-lista-pedidos` (T-M4-04, RF-VEN-06, RN-PAG-01, D-024).

## Triage

| # | Hallazgo | Decisión | Resolución |
| --- | --- | --- | --- |
| 1 | La lista y los contadores no filtraban `deleted_at` | FIX | `vivo()` en `filtrarPedidos` y `contarVistas` |
| 2 | Error o carga de clientes dejaba «…» y «Sin resultados» falsos | FIX | mapa vacío + aviso en error; la búsqueda por cliente espera a que carguen |
| 3 | `Number()` laxo en `total` y `valor` de pagos (`''`, `null`, `true`) | FIX | helper `numero()` estricto |
| 4 | Faltaban pruebas: Desde > Hasta, fecha de calendario, estado desconocido, estados sin segmento | FIX | pruebas nuevas; Desde > Hasta avisa en pantalla |
| 5 | El aviso «últimos 90 días» prometía una ventana que el pull no garantiza | FIX | «guardados en este teléfono: abiertos y finalizados recientes»; D-024 ajustada |
| 6 | Exports de `ETIQUETA_ESTADO_VENTA` y `FilaVenta` | CONTEST | se conservan: CAM-58 (detalle) los reutiliza |

Pruebas: rojo en `8516c37`, verde después. Suite web 878, tipos y lint limpios.
