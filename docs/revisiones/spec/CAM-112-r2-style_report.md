# CAM-112 · Segunda ronda, etapa 9: redacción técnica

Revisor: `egm-style`. Alcance: `PLAN.md:194-229`, SPEC (RF-COM-03/05/08, §10.1 línea 264, §10.3 línea 287) y D-018 (`DECISIONS.md:453-464`). Los tres textos coinciden en cuándo se recibe, se paga y se cancela; los hallazgos son de claridad y términos, salvo uno de contenido (3).

## 🟡 Major

1. **PLAN 199:** la regla de fecha no aplica a las tres ops (`cancelar` no tiene fecha) y «posterior a mañana» no dice a qué campo. Reescribir: «**Fecha** (`recepcion.fecha`, `pagos[].fecha`; no aplica a `cancelar`): la manda el cliente; si falta, hoy en Bogotá. Posterior a mañana (Bogotá): `E_FECHA`.»
2. **PLAN 216 y 207:** estados enunciados de dos formas; 216 («Estado distinto de `cancelada` (`E_ESTADO`)») se lee al revés, y mezcla el `E_PAGO` de la apertura con la regla de estado. Reescribir: «Estado permitido: cualquiera salvo `cancelada` (`E_ESTADO`). Orden de apertura: `E_PAGO: una compra de apertura no admite pagos (RN-COM-04)`, como 0012.» En 198 decir en qué paso va cada `E_PAGO`: apertura tras `E_ESTADO`; exceso al final.
3. **D-018:458 contradice PLAN 216:** «se paga cualquiera que no esté cancelada» omite la apertura. Reescribir: «Se paga toda orden no cancelada y que no sea de apertura, sin pasar del total. Puede quedar saldo.»
4. **D-018:459:** «un encargo no entregado se puede cerrar siempre» exagera (una `recibida_parcial` no se cancela; lo admite D-018:462 (2)). Reescribir: «Un encargo sin recibir se puede cancelar aunque tenga pagos.»
5. **PLAN 207:** «La compra de apertura nace `recibida`, así que cae aquí» parece que la apertura se puede recibir. Reescribir: «Una compra de apertura nace `recibida`: `recibir` la rechaza con `E_ESTADO`.»
6. **PLAN 208** junta cinco reglas en una oración y usa `[E8]` (y `[E1]` en 190) sin definir. Pasar a lista con el código al final de cada línea: `items` no vacío (`DATOS_INVALIDOS`); `cantidad > 0` (`DATOS_INVALIDOS`); cada `orden_item_id` pertenece a la orden (`E_REF`); artículo con `controla_vencimiento` exige `fecha_vencimiento` (`E_VENCIMIENTO`, RN-COM-02); recibido antes + esta op ≤ pedido, sumando filas repetidas del mismo ítem (`E_SOBRE_RECEPCION`, RN-COM-01). Quitar `[E8]`/`[E1]` o remitir al documento que los define.
7. **«Vencimiento» significa dos cosas:** SPEC RF-COM-05 («el modelo soporta saldo y vencimiento») se refiere al plazo de pago; `E_VENCIMIENTO` al del lote. Reescribir RF-COM-05: «saldo y fecha límite de pago», o quitar «y vencimiento».
8. **PLAN 218:** la salida `{pago_ids, pagado, saldo, estado}` no dice de qué es `estado` ni si `pagar` lo cambia. Escribir «`estado` es el de la orden; `pagar` no lo modifica» (confirmar antes).
9. **Idempotencia con tres nombres:** 200 dice `sync_ops`, 229 `aplicar_ops`, 190 `op_id`/`ya_aplicada`. Usar el nombre real: «La idempotencia la resuelve `aplicar_ops` por `op_id`; las filas nuevas dejan `op_id` nulo (como 0009).» `E_DUPLICADO`: «Un `id` repetido (de recepción, ítem o pago) da `E_DUPLICADO` y detiene la cola»; hoy no aparece en la cadena de 198.
10. **D-018:463:** «recibe `E_ESTADO`» usa «recibir» en dos sentidos; decir «el servidor responde `E_ESTADO`». «Registrar el hecho de otra forma» no es ejecutable: nombrar la salida (p. ej. descartar la op en Pendientes y, si la recepción ocurrió, registrar una compra nueva); confirmar antes.
11. **Términos:** orden / compra / encargo / OC / pedida se alternan. Usar «orden» en los contratos y «encargo» solo para `pedida` con fecha esperada (RF-COM-03). «Anticipo» (SPEC RF-COM-08, D-018) y «pagos que ya existan» (PLAN 225) son lo mismo: «pagos ya registrados».
12. **SPEC RF-COM-08:** «solo antes de recibir (estado `pedida`)» es ambiguo con una recepción parcial. Reescribir: «Solo en estado `pedida` (sin recepciones).»

## 🟢 Nit

13. «Manejador», «función» y «op» nombran lo mismo (PLAN 194, 198): usar «función `op_orden_compra_*`» u «op». 
14. PLAN 198 «`E_ESTADO`, código nuevo para compras»: mejor «(`E_ESTADO` ya existe en ventas, RN-PAG-02)».
15. PLAN 225 mezcla dos ideas: «Los pagos existentes no se tocan. El motivo se guarda en `eventos_estado` (`entidad = 'orden_compra'`) mediante `trg_oc_estado`.» Quitar `motivo_estado` si no es esencial.
16. PLAN 227 junta cuatro cambios y una prohibición: pasar a lista (entradas de `TIPOS_OP`, `resumirOp`, comentario de `tiposOp.ts` y AGENTS regla 6, restricción de `_pendiente`).
17. D-018:462: cuatro puntos largos en una línea → sublista; sobran «deuda consciente» y «ticket aparte»; el punto (1) «ya pasa con los encargos pagados al crearlos» es ambiguo: decir qué pasa.
18. «Solo con conexión» tiene tres redacciones (RF-COM-08, SPEC 265 «Requiere servidor», SPEC 287 «nunca se encola»): elegir «Requiere conexión».
19. **SPEC D10 (línea 69)** no se actualizó: dice que offline solo se registra «una compra (con su recepción y pago)»; añadir «y su recepción o pago posterior».
