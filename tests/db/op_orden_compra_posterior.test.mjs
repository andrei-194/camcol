// Pruebas de la migración 0018_ops_orden_compra.sql en Postgres real (PGlite). Ejecutar: npm run test:db
// T-M1-19 (CAM-112) · RF-COM-03/05/08, RN-COM-01/02/03/04, [E8]: ops orden_compra.recibir, .pagar y .cancelar.
// La concurrencia (bloqueo `for update` de la orden) no se puede probar aquí (una sola conexión): va en
// tests/integration/op_orden_compra_posterior.test.mjs.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite({ extensions: { pg_trgm } });
const migracion = (f) => readFileSync(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8');

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`);
for (const f of ['0001_core.sql', '0002_sync.sql', '0003_aplicar_ops.sql', '0006_fix_touch_padre.sql', '0007_op_tercero.sql',
                 '0008_op_compra.sql', '0011_candado_finalizados.sql', '0012_compra_apertura.sql',
                 '0013_cerrar_escritura_directa.sql', '0015_validaciones_pedido.sql', '0016_movimientos_solo_internos.sql',
                 '0017_reembolsos.sql', '0018_ops_orden_compra.sql']) {
  if (!existsSync(new URL(`../../supabase/migrations/${f}`, import.meta.url))) {
    console.log(`  (aún no existe ${f}: las pruebas de las ops posteriores deben fallar)`);
    continue;
  }
  await db.exec(migracion(f));
}

const USER_A = '00000000-0000-0000-0000-00000000000a';
const USER_X = '00000000-0000-0000-0000-0000000000ff';
await db.exec(`
  insert into auth.users (id) values ('${USER_A}'), ('${USER_X}');
  insert into miembros (user_id, nombre) values ('${USER_A}', 'Socio A');
  select set_config('request.jwt.claim.sub', '${USER_A}', false);
`);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const num = (v) => Number(v);

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✔', name); }
  catch (e) { console.log('  ✖', name, '\n     ', e.message); process.exitCode = 1; }
};

const uid = (n) => `cccccccc-0000-0000-0000-${String(n).padStart(12, '0')}`;
let contador = 1000;
const nuevoId = () => uid(++contador);
const aplicar = async (op) => (await one(`select aplicar_ops($1::jsonb) r`, [JSON.stringify([op])])).r.resultados[0];
const registrar = (datos) => ({ op_id: nuevoId(), tipo: 'orden_compra.registrar', datos });
const recibir = (datos, op_id = nuevoId()) => ({ op_id, tipo: 'orden_compra.recibir', datos });
const pagar = (datos, op_id = nuevoId()) => ({ op_id, tipo: 'orden_compra.pagar', datos });
const cancelar = (datos, op_id = nuevoId()) => ({ op_id, tipo: 'orden_compra.cancelar', datos });
const codigo = (r) => r.error?.codigo;

const PROV = uid(1);
const prod = (await one(`insert into productos (nombre, categoria) values ('Café', 'Café') returning id`)).id;
await db.exec(`insert into terceros (id, nombre, es_proveedor) values ('${PROV}', 'Don Luis (finca)', true)`);
const art = async (nombre, vence = false) => (await one(
  `insert into articulos (producto_id, proveedor_id, nombre, presentacion_cantidad, presentacion_unidad, controla_vencimiento)
   values ($1, $2, $3, 500, 'g', $4) returning id`, [prod, PROV, nombre, vence])).id;
const CAFE = await art('Café 500 g');
const CAFE2 = await art('Café 250 g');
const CREMA = await art('Crema 120 g', true);

// Encargo de 20 und a 10.000 = 200.000, sin recepción ni pagos (estado pedida). Devuelve ids.
const encargo = async (items = [{ articulo_id: CAFE, cantidad: 20, costo_unitario: 10000 }], extra = {}) => {
  const r = await aplicar(registrar({ orden: { proveedor_id: PROV, modalidad: 'encargo' }, items, ...extra }));
  assert.equal(r.status, 'ok', JSON.stringify(r));
  return { orden: r.resultado.orden_id, items: r.resultado.item_ids, total: num(r.resultado.total) };
};
const estado = async (o) => (await one(`select estado from ordenes_compra where id=$1`, [o])).estado;
const stockDe = async (a) => num((await one(`select coalesce(sum(cantidad),0) s from movimientos_inventario where articulo_id=$1`, [a])).s);
const conteo = async (t) => num((await one(`select count(*) n from ${t}`)).n);
const pagadoDe = async (o) => num((await one(`select coalesce(sum(valor),0) p from pagos where orden_compra_id=$1 and direccion='pago'`, [o])).p);
const fila = (oi, cantidad, extra = {}) => ({ orden_item_id: oi, cantidad, ...extra });
const rec = (items, extra = {}) => ({ items, ...extra });

console.log('\nT-M1-19 · orden_compra.recibir / .pagar / .cancelar');

await test('[RF-COM-03] los tres tipos están registrados en tipos_op', async () => {
  const t = await q(`select tipo, funcion from tipos_op where tipo like 'orden_compra.%' order by tipo`);
  const por = Object.fromEntries(t.map((x) => [x.tipo, x.funcion]));
  assert.equal(por['orden_compra.recibir'], 'op_orden_compra_recibir');
  assert.equal(por['orden_compra.pagar'], 'op_orden_compra_pagar');
  assert.equal(por['orden_compra.cancelar'], 'op_orden_compra_cancelar');
});

// ------------------------------------------------------------------ recibir
console.log('\n  recibir');

await test('[RF-COM-03][E8] encargo de 20: recibir 8 → recibida_parcial, stock +8; recibir 12 → recibida', async () => {
  const e = await encargo();
  const r1 = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 8)]) }));
  assert.equal(r1.status, 'ok', JSON.stringify(r1));
  assert.equal(r1.resultado.estado, 'recibida_parcial');
  assert.deepEqual(r1.resultado.recibido, [{ orden_item_id: e.items[0], cantidad_recibida: 8 }]);
  assert.ok(r1.resultado.recepcion_id);
  assert.equal(await stockDe(CAFE), 8);
  const v = await one(`select fisico, en_camino from v_stock where articulo_id=$1`, [CAFE]);
  assert.equal(num(v.fisico), 8);
  assert.equal(num(v.en_camino), 12);
  const r2 = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 12)]) }));
  assert.equal(r2.status, 'ok', JSON.stringify(r2));
  assert.equal(r2.resultado.estado, 'recibida');
  assert.equal(r2.resultado.recibido[0].cantidad_recibida, 20, 'acumulado, no delta');
  assert.equal(await stockDe(CAFE), 20);
});

await test('[RN-COM-01][E8] recibir más de lo pedido (acumulado) → E_SOBRE_RECEPCION sin escribir nada', async () => {
  const e = await encargo();
  await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 8)]) }));
  const antes = { rec: await conteo('recepciones'), stock: await stockDe(CAFE) };
  const r = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 13)]) }));
  assert.equal(codigo(r), 'E_SOBRE_RECEPCION', JSON.stringify(r));
  assert.equal(await conteo('recepciones'), antes.rec);
  assert.equal(await stockDe(CAFE), antes.stock);
  assert.equal(await estado(e.orden), 'recibida_parcial');
});

await test('[RN-COM-01] filas repetidas de un mismo ítem en la misma op se suman', async () => {
  const e = await encargo();
  const r = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 12), fila(e.items[0], 9)]) }));
  assert.equal(codigo(r), 'E_SOBRE_RECEPCION', JSON.stringify(r));
});

await test('[RN-COM-02] artículo con vencimiento: sin fecha → E_VENCIMIENTO; con fecha crea el lote', async () => {
  const e = await encargo([{ articulo_id: CREMA, cantidad: 10, costo_unitario: 5000 }]);
  const sin = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 5)]) }));
  assert.equal(codigo(sin), 'E_VENCIMIENTO', JSON.stringify(sin));
  const con = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 5, { fecha_vencimiento: '2027-06-30' })]) }));
  assert.equal(con.status, 'ok', JSON.stringify(con));
  const lote = await one(`select fecha_vencimiento::text f from lotes where articulo_id=$1`, [CREMA]);
  assert.equal(lote.f, '2027-06-30');
});

await test('[RF-COM-03] costo promedio y stock siguen a los triggers tras dos recepciones a costos distintos', async () => {
  const a = await art('Café costo 1');
  const e1 = await encargo([{ articulo_id: a, cantidad: 10, costo_unitario: 10000 }]);
  const e2 = await encargo([{ articulo_id: a, cantidad: 10, costo_unitario: 14000 }]);
  await aplicar(recibir({ orden_id: e1.orden, recepcion: rec([fila(e1.items[0], 10)]) }));
  await aplicar(recibir({ orden_id: e2.orden, recepcion: rec([fila(e2.items[0], 10)]) }));
  assert.equal(num((await one(`select costo_promedio c from articulos where id=$1`, [a])).c), 12000);
  assert.equal(await stockDe(a), 20);
});

await test('[E8] E_REF: orden inexistente, ítem de otra orden, borrada', async () => {
  const e = await encargo();
  const otra = await encargo([{ articulo_id: CAFE2, cantidad: 5, costo_unitario: 8000 }]);
  const noExiste = await aplicar(recibir({ orden_id: uid(9999), recepcion: rec([fila(e.items[0], 1)]) }));
  assert.equal(codigo(noExiste), 'E_REF', JSON.stringify(noExiste));
  const ajeno = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(otra.items[0], 1)]) }));
  assert.equal(codigo(ajeno), 'E_REF', JSON.stringify(ajeno));
  await q(`update ordenes_compra set deleted_at = now() where id=$1`, [otra.orden]);
  const borrada = await aplicar(recibir({ orden_id: otra.orden, recepcion: rec([fila(otra.items[0], 1)]) }));
  assert.equal(codigo(borrada), 'E_REF', JSON.stringify(borrada));
});

await test('[E8] DATOS_INVALIDOS: orden_id ausente o no uuid, items vacío, cantidad ≤ 0, falta orden_item_id', async () => {
  const e = await encargo();
  const casos = [
    { recepcion: rec([fila(e.items[0], 1)]) },
    { orden_id: 'no-es-uuid', recepcion: rec([fila(e.items[0], 1)]) },
    { orden_id: e.orden, recepcion: rec([]) },
    { orden_id: e.orden },
    { orden_id: e.orden, recepcion: rec([fila(e.items[0], 0)]) },
    { orden_id: e.orden, recepcion: rec([fila(e.items[0], -3)]) },
    { orden_id: e.orden, recepcion: rec([{ cantidad: 2 }]) },
  ];
  for (const datos of casos) {
    const r = await aplicar(recibir(datos));
    assert.equal(codigo(r), 'DATOS_INVALIDOS', `${JSON.stringify(datos)} → ${JSON.stringify(r)}`);
  }
  assert.equal(await estado(e.orden), 'pedida');
});

await test('[RF-COM-03] E_ESTADO: recibir una orden recibida, cancelada o de apertura', async () => {
  const completa = await encargo();
  await aplicar(recibir({ orden_id: completa.orden, recepcion: rec([fila(completa.items[0], 20)]) }));
  const r1 = await aplicar(recibir({ orden_id: completa.orden, recepcion: rec([fila(completa.items[0], 1)]) }));
  assert.equal(codigo(r1), 'E_ESTADO', JSON.stringify(r1));
  const cancelada = await encargo();
  await aplicar(cancelar({ orden_id: cancelada.orden, motivo: 'no llegó' }));
  const r2 = await aplicar(recibir({ orden_id: cancelada.orden, recepcion: rec([fila(cancelada.items[0], 1)]) }));
  assert.equal(codigo(r2), 'E_ESTADO', JSON.stringify(r2));
  const ap = await aplicar(registrar({
    orden: { proveedor_id: PROV, modalidad: 'apertura' }, items: [{ articulo_id: CAFE2, cantidad: 4, costo_unitario: 8000 }],
    recepcion: { items: [{ item: 0, cantidad: 4 }] },
  }));
  assert.equal(ap.status, 'ok', JSON.stringify(ap));
  const r3 = await aplicar(recibir({ orden_id: ap.resultado.orden_id, recepcion: rec([fila(ap.resultado.item_ids[0], 1)]) }));
  assert.equal(codigo(r3), 'E_ESTADO', JSON.stringify(r3));
});

await test('[RF-COM-03] fecha: futura → E_FECHA; AAAA-MM-DD se guarda como medianoche de Bogotá', async () => {
  const e = await encargo();
  const futura = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { fecha: '2999-01-01' }) }));
  assert.equal(codigo(futura), 'E_FECHA', JSON.stringify(futura));
  const r = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { fecha: '2026-03-05' }) }));
  assert.equal(r.status, 'ok', JSON.stringify(r));
  const f = await one(`select (fecha at time zone 'America/Bogota')::text f from recepciones where id=$1`, [r.resultado.recepcion_id]);
  assert.equal(f.f, '2026-03-05 00:00:00');
});

await test('[RF-COM-03] sin fecha usa now(); una fecha anterior a la de la orden es válida', async () => {
  const e = await encargo();
  const r = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)]) }));
  const d = await one(`select abs(extract(epoch from (now() - fecha))) s from recepciones where id=$1`, [r.resultado.recepcion_id]);
  assert.ok(num(d.s) < 120);
  const vieja = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { fecha: '2001-01-01' }) }));
  assert.equal(vieja.status, 'ok', JSON.stringify(vieja));
});

await test('[RN-COM-01] atomicidad: una fila válida y otra inválida no dejan recepción, lote ni stock', async () => {
  const e = await encargo([{ articulo_id: CAFE, cantidad: 20, costo_unitario: 10000 }, { articulo_id: CREMA, cantidad: 4, costo_unitario: 6000 }]);
  const antes = { rec: await conteo('recepciones'), mov: await conteo('movimientos_inventario'), lotes: await conteo('lotes') };
  const r = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 5), fila(e.items[1], 2)]) }));   // crema sin vencimiento
  assert.equal(codigo(r), 'E_VENCIMIENTO', JSON.stringify(r));
  assert.deepEqual({ rec: await conteo('recepciones'), mov: await conteo('movimientos_inventario'), lotes: await conteo('lotes') }, antes);
});

await test('[RF-SYN-04] idempotencia: el mismo op_id no recibe dos veces; las filas nuevas dejan op_id nulo', async () => {
  const e = await encargo();
  const op = recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 5)]) });
  const r1 = await aplicar(op);
  const r2 = await aplicar(op);
  assert.equal(r1.status, 'ok');
  assert.equal(r2.status, 'ya_aplicada');
  assert.equal(num((await one(`select sum(cantidad_recibida) c from ordenes_compra_items where orden_id=$1`, [e.orden])).c), 5);
  assert.equal((await one(`select op_id from recepciones where id=$1`, [r1.resultado.recepcion_id])).op_id, null);
});

await test('un id de recepción repetido con otro op_id → E_DUPLICADO y detiene la cola', async () => {
  const e = await encargo();
  const id = nuevoId();
  await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { id }) }));
  const res = (await one(`select aplicar_ops($1::jsonb) r`, [JSON.stringify([
    recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { id }) })])])).r;
  assert.equal(codigo(res.resultados[0]), 'E_DUPLICADO', JSON.stringify(res));
  assert.equal(res.detener_cola, true);
});

// ------------------------------------------------------------------ pagar
console.log('\n  pagar');

await test('[RF-COM-05] pago parcial: pagado 60.000, saldo 140.000; el segundo lo completa; el estado no cambia', async () => {
  const e = await encargo();
  const r1 = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 60000, pagado_por: USER_A }] }));
  assert.equal(r1.status, 'ok', JSON.stringify(r1));
  assert.equal(num(r1.resultado.pagado), 60000);
  assert.equal(num(r1.resultado.saldo), 140000);
  assert.equal(r1.resultado.estado, 'pedida');
  assert.equal(r1.resultado.pago_ids.length, 1);
  const r2 = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'nequi', valor: 100000 }, { medio: 'efectivo', valor: 40000 }] }));
  assert.equal(num(r2.resultado.pagado), 200000);
  assert.equal(num(r2.resultado.saldo), 0);
  assert.equal(await pagadoDe(e.orden), 200000);
  assert.equal(await estado(e.orden), 'pedida');
});

await test('[RF-COM-05] pagar pasa también en recibida_parcial y recibida', async () => {
  const e = await encargo();
  await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 5)]) }));
  const r = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 50000 }] }));
  assert.equal(r.status, 'ok', JSON.stringify(r));
  assert.equal(r.resultado.estado, 'recibida_parcial');
});

await test('[RF-COM-05] superar el total (acumulado) → E_PAGO sin escribir nada', async () => {
  const e = await encargo();
  await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 150000 }] }));
  const antes = await conteo('pagos');
  const r = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 30000 }, { medio: 'nequi', valor: 30000 }] }));
  assert.equal(codigo(r), 'E_PAGO', JSON.stringify(r));
  assert.equal(await conteo('pagos'), antes);
  assert.equal(await pagadoDe(e.orden), 150000);
});

await test('[RN-COM-04] una compra de apertura no admite pagos (E_PAGO con el mensaje de 0012)', async () => {
  const ap = await aplicar(registrar({
    orden: { proveedor_id: PROV, modalidad: 'apertura' }, items: [{ articulo_id: CAFE2, cantidad: 4, costo_unitario: 8000 }],
    recepcion: { items: [{ item: 0, cantidad: 4 }] },
  }));
  const r = await aplicar(pagar({ orden_id: ap.resultado.orden_id, pagos: [{ medio: 'efectivo', valor: 1000 }] }));
  assert.equal(codigo(r), 'E_PAGO', JSON.stringify(r));
  assert.match(r.error.mensaje, /una compra de apertura no admite pagos \(RN-COM-04\)/);
  const vacio = await aplicar(pagar({ orden_id: ap.resultado.orden_id, pagos: [] }));
  assert.equal(codigo(vacio), 'E_PAGO', 'la apertura se rechaza antes de validar los campos');
});

await test('[RF-COM-05] E_ESTADO: pagar una orden cancelada', async () => {
  const e = await encargo();
  await aplicar(cancelar({ orden_id: e.orden, motivo: 'no entregó' }));
  const r = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 1000 }] }));
  assert.equal(codigo(r), 'E_ESTADO', JSON.stringify(r));
});

await test('[RF-COM-05] DATOS_INVALIDOS y E_REF: pagos vacío, valor ≤ 0, medio inválido, orden inexistente, pagador que no es socio', async () => {
  const e = await encargo();
  const malos = [
    { orden_id: e.orden, pagos: [] },
    { orden_id: e.orden },
    { orden_id: 'x', pagos: [{ medio: 'efectivo', valor: 10 }] },
    { orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 0 }] },
    { orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: -5 }] },
    { orden_id: e.orden, pagos: [{ medio: 'trueque', valor: 100 }] },
  ];
  for (const datos of malos) {
    const r = await aplicar(pagar(datos));
    assert.equal(codigo(r), 'DATOS_INVALIDOS', `${JSON.stringify(datos)} → ${JSON.stringify(r)}`);
  }
  const sin = await aplicar(pagar({ orden_id: uid(9998), pagos: [{ medio: 'efectivo', valor: 10 }] }));
  assert.equal(codigo(sin), 'E_REF', JSON.stringify(sin));
  const socio = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 10, pagado_por: USER_X }] }));
  assert.equal(codigo(socio), 'E_REF', JSON.stringify(socio));
  assert.equal(await pagadoDe(e.orden), 0);
});

await test('[RF-COM-05] fecha: futura → E_FECHA; AAAA-MM-DD → medianoche de Bogotá; sin fecha → now()', async () => {
  const e = await encargo();
  const futura = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 10, fecha: '2999-01-01' }] }));
  assert.equal(codigo(futura), 'E_FECHA', JSON.stringify(futura));
  const r = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 10, fecha: '2026-03-05' }, { medio: 'efectivo', valor: 10 }] }));
  const f = await q(`select (fecha at time zone 'America/Bogota')::text f, abs(extract(epoch from (now() - fecha))) s
                       from pagos where id = any($1::uuid[]) order by created_at, id`, [r.resultado.pago_ids]);
  assert.ok(f.some((x) => x.f === '2026-03-05 00:00:00'));
  assert.ok(f.some((x) => num(x.s) < 120));
});

await test('atomicidad de pagar: un pago válido y otro inválido no dejan ninguno', async () => {
  const e = await encargo();
  const r = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 10000 }, { medio: 'efectivo', valor: -1 }] }));
  assert.equal(codigo(r), 'DATOS_INVALIDOS');
  assert.equal(await pagadoDe(e.orden), 0);
});

await test('idempotencia de pagar: el mismo op_id no paga dos veces; op_id nulo en pagos; id repetido → E_DUPLICADO', async () => {
  const e = await encargo();
  const id = nuevoId();
  const op = pagar({ orden_id: e.orden, pagos: [{ id, medio: 'efectivo', valor: 5000 }] });
  const r1 = await aplicar(op);
  const r2 = await aplicar(op);
  assert.equal(r1.status, 'ok'); assert.equal(r2.status, 'ya_aplicada');
  assert.equal(await pagadoDe(e.orden), 5000);
  assert.equal((await one(`select op_id from pagos where id=$1`, [id])).op_id, null);
  const dup = await aplicar(pagar({ orden_id: e.orden, pagos: [{ id, medio: 'efectivo', valor: 5000 }] }));
  assert.equal(codigo(dup), 'E_DUPLICADO', JSON.stringify(dup));
});

// ------------------------------------------------------------------ cancelar
console.log('\n  cancelar');

await test('[RF-COM-08][RN-COM-03] cancelar una pedida: queda cancelada y el motivo va a eventos_estado', async () => {
  const e = await encargo();
  const r = await aplicar(cancelar({ orden_id: e.orden, motivo: '  El campesino no entregó  ' }));
  assert.equal(r.status, 'ok', JSON.stringify(r));
  assert.deepEqual(r.resultado, { orden_id: e.orden, estado: 'cancelada' });
  assert.equal(await estado(e.orden), 'cancelada');
  const ev = await one(`select estado_anterior, estado_nuevo, motivo from eventos_estado
                         where entidad='orden_compra' and entidad_id=$1 and estado_nuevo='cancelada'`, [e.orden]);
  assert.equal(ev.estado_anterior, 'pedida');
  assert.equal(ev.motivo, 'El campesino no entregó', 'btrim');
  assert.equal((await one(`select motivo_estado from ordenes_compra where id=$1`, [e.orden])).motivo_estado, null);
});

await test('[RF-COM-08] el motivo es obligatorio y debe ser texto: vacío, solo espacios, ausente o no texto → DATOS_INVALIDOS', async () => {
  const e = await encargo();
  for (const motivo of ['', '   ', undefined, 123, { a: 1 }]) {
    const r = await aplicar(cancelar({ orden_id: e.orden, motivo }));
    assert.equal(codigo(r), 'DATOS_INVALIDOS', `${JSON.stringify(motivo)} → ${JSON.stringify(r)}`);
  }
  const sinId = await aplicar(cancelar({ motivo: 'x' }));
  assert.equal(codigo(sinId), 'DATOS_INVALIDOS');
  assert.equal(await estado(e.orden), 'pedida');
});

await test('[RN-COM-03][E8] no se cancela una orden con recepción: recibida_parcial y recibida → E_ESTADO', async () => {
  const parcial = await encargo();
  await aplicar(recibir({ orden_id: parcial.orden, recepcion: rec([fila(parcial.items[0], 5)]) }));
  const r1 = await aplicar(cancelar({ orden_id: parcial.orden, motivo: 'x' }));
  assert.equal(codigo(r1), 'E_ESTADO', JSON.stringify(r1));
  const total = await encargo();
  await aplicar(recibir({ orden_id: total.orden, recepcion: rec([fila(total.items[0], 20)]) }));
  const r2 = await aplicar(cancelar({ orden_id: total.orden, motivo: 'x' }));
  assert.equal(codigo(r2), 'E_ESTADO', JSON.stringify(r2));
  assert.equal(await estado(parcial.orden), 'recibida_parcial');
});

await test('[RF-COM-08] cancelar una ya cancelada → E_ESTADO; orden inexistente → E_REF', async () => {
  const e = await encargo();
  await aplicar(cancelar({ orden_id: e.orden, motivo: 'a' }));
  const otra = await aplicar(cancelar({ orden_id: e.orden, motivo: 'b' }));
  assert.equal(codigo(otra), 'E_ESTADO', JSON.stringify(otra));
  const sin = await aplicar(cancelar({ orden_id: uid(9997), motivo: 'b' }));
  assert.equal(codigo(sin), 'E_REF', JSON.stringify(sin));
});

await test('[RF-COM-08] una pedida con pagos se cancela y los pagos se conservan', async () => {
  const e = await encargo();
  await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 80000 }] }));
  const r = await aplicar(cancelar({ orden_id: e.orden, motivo: 'no entregó el anticipo' }));
  assert.equal(r.status, 'ok', JSON.stringify(r));
  assert.equal(await estado(e.orden), 'cancelada');
  assert.equal(await pagadoDe(e.orden), 80000);
});

await test('[RN-COM-04] cancelar una compra de apertura (ya recibida) → E_ESTADO', async () => {
  const ap = await aplicar(registrar({
    orden: { proveedor_id: PROV, modalidad: 'apertura' }, items: [{ articulo_id: CAFE2, cantidad: 2, costo_unitario: 8000 }],
    recepcion: { items: [{ item: 0, cantidad: 2 }] },
  }));
  const r = await aplicar(cancelar({ orden_id: ap.resultado.orden_id, motivo: 'x' }));
  assert.equal(codigo(r), 'E_ESTADO', JSON.stringify(r));
});

await test('[RF-COM-03][RF-COM-05] fecha infinita o palabra clave → DATOS_INVALIDOS (nunca se guarda -infinity)', async () => {
  const e = await encargo();
  for (const fecha of ['-infinity', 'infinity', 'epoch', 'yesterday']) {
    const r1 = await aplicar(pagar({ orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 10, fecha }] }));
    assert.equal(codigo(r1), 'DATOS_INVALIDOS', `pagar ${fecha} → ${JSON.stringify(r1)}`);
    const r2 = await aplicar(recibir({ orden_id: e.orden, recepcion: rec([fila(e.items[0], 1)], { fecha }) }));
    assert.equal(codigo(r2), 'DATOS_INVALIDOS', `recibir ${fecha} → ${JSON.stringify(r2)}`);
  }
  assert.equal(num((await one(`select count(*) n from pagos where orden_compra_id=$1`, [e.orden])).n), 0);
});

await test('[RF-COM-03][RN-COM-03] el estado se valida antes que los campos: E_ESTADO aunque items o motivo sean inválidos', async () => {
  const cancelada = await encargo();
  await aplicar(cancelar({ orden_id: cancelada.orden, motivo: 'no llegó' }));
  const r1 = await aplicar(recibir({ orden_id: cancelada.orden, recepcion: rec([fila(cancelada.items[0], 1)], { fecha: 'basura' }) }));
  assert.equal(codigo(r1), 'E_ESTADO', JSON.stringify(r1));
  const r1b = await aplicar(recibir({ orden_id: cancelada.orden, recepcion: rec([]) }));
  assert.equal(codigo(r1b), 'E_ESTADO', JSON.stringify(r1b));
  const recibida = await encargo();
  await aplicar(recibir({ orden_id: recibida.orden, recepcion: rec([fila(recibida.items[0], 20)]) }));
  const r2 = await aplicar(cancelar({ orden_id: recibida.orden, motivo: '' }));
  assert.equal(codigo(r2), 'E_ESTADO', JSON.stringify(r2));
});

console.log(`\n${passed} pruebas pasaron${process.exitCode ? ' (hay fallas)' : ''}`);
