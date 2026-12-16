// Pruebas de la migración 0020_op_pago_cobrar.sql en Postgres real (PGlite). Ejecutar: npm run test:db
// T-M1-21 (CAM-116) · RF-PAG-01, RF-PAG-05, RN-PAG-01, RN-PAG-02, D-027: op pago.cobrar (solo con conexión, D-009).
// Contrato: PLAN §4.3. La concurrencia (dos cobros sobre el último saldo) va en tests/integration/reembolsos.test.mjs.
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
                 '0008_op_compra.sql', '0010_op_pedido_venta.sql', '0011_candado_finalizados.sql', '0012_compra_apertura.sql',
                 '0013_cerrar_escritura_directa.sql', '0015_validaciones_pedido.sql', '0016_movimientos_solo_internos.sql',
                 '0017_reembolsos.sql', '0018_ops_orden_compra.sql', '0019_ops_pedido_venta.sql', '0020_op_pago_cobrar.sql']) {
  if (!existsSync(new URL(`../../supabase/migrations/${f}`, import.meta.url))) {
    console.log(`  (aún no existe ${f}: las pruebas de pago.cobrar deben fallar)`);
    continue;
  }
  await db.exec(migracion(f));
}

const USER_A = '00000000-0000-0000-0000-00000000000a';
await db.exec(`
  insert into auth.users (id) values ('${USER_A}');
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

const uid = (n) => `eeeeeeee-0000-0000-0000-${String(n).padStart(12, '0')}`;
let contador = 1000;
const nuevoId = () => uid(++contador);
const aplicar = async (op) => (await one(`select aplicar_ops($1::jsonb) r`, [JSON.stringify([op])])).r.resultados[0];
const op = (tipo, datos, op_id = nuevoId()) => ({ op_id, tipo, datos });
const cobroOp = (datos, op_id) => op('pago.cobrar', { medio: 'nequi', ...datos }, op_id);
const codigo = (r) => r.error?.codigo;
const ok = (r) => { assert.equal(r.status, 'ok', JSON.stringify(r)); return r.resultado; };
const falla = (r, cod) => { assert.equal(codigo(r), cod, JSON.stringify(r)); return r; };

// ------------------------------------------------------------------ datos base
const CLI = uid(900);
await db.exec(`insert into terceros (id, nombre, es_cliente, telefono, consentimiento_datos, consentimiento_en)
               values ('${CLI}', 'Marta Gómez', true, '3001112233', true, now())`);
const PUBLICA = (await one(`select id from listas_precio where es_publica`)).id;
const prod = (await one(`insert into productos (nombre, categoria) values ('Café', 'Café') returning id`)).id;
const CAFE = (await one(
  `insert into articulos (producto_id, nombre, presentacion_cantidad, presentacion_unidad, tasa_impuesto)
   values ($1, 'Café Jardín 250 g', 500, 'g', 0) returning id`, [prod])).id;
await db.query(`insert into precios (lista_id, articulo_id, precio, cantidad_minima) values ($1,$2,20000,1)`, [PUBLICA, CAFE]);

// ------------------------------------------------------------------ fixtures: el pedido se crea con la op pedido_venta.crear; estado, cobros previos y stock van por SQL
// Pedido de 2 x 20.000 = 40.000 en `recibido`.
const crearPedido = async (extra = {}) => {
  const x = ok(await aplicar(op('pedido_venta.crear', { pedido: { cliente_id: CLI, ...extra }, items: [{ articulo_id: CAFE, cantidad: 2 }] })));
  assert.equal(num(x.total), 40000);
  return x.pedido_id;
};
const forzar = (id, estado, motivo = null) => db.query(`update pedidos_venta set estado=$2, motivo_estado=$3 where id=$1`, [id, estado, motivo]);
const cobrarSql = (id, valor) => db.query(`insert into pagos (direccion, pedido_venta_id, medio, valor) values ('cobro',$1,'nequi',$2)`, [id, valor]);
const stock = (n) => db.query(`insert into movimientos_inventario (articulo_id, tipo, cantidad, costo_unitario, motivo) values ($1,'ajuste',$2,9000,'inicial')`, [CAFE, n]);
const cobrosDe = (id) => q(`select * from pagos where pedido_venta_id=$1 and direccion='cobro' order by fecha, id`, [id]);
const movimientos = async () => num((await one(`select count(*) c from movimientos_inventario`)).c);
const finalizado = async () => {
  const id = await crearPedido({ envio_costo: 8000 });   // transportadora: finalizar exige envio_costo (0015)
  await stock(10);
  await cobrarSql(id, 40000);
  await forzar(id, 'confirmado');
  await forzar(id, 'finalizado');
  return id;
};
const hoyBogota = async () => (await one(`select (now() at time zone 'America/Bogota')::date::text d`)).d;
const diaMas = async (n) => (await one(`select ((now() at time zone 'America/Bogota')::date + $1::int)::text d`, [n])).d;

console.log('\nT-M1-21 · pago.cobrar');

await test('[RF-PAG-01] pago.cobrar está registrado en tipos_op', async () => {
  const t = await one(`select funcion from tipos_op where tipo = 'pago.cobrar'`);
  assert.equal(t?.funcion, 'op_pago_cobrar');
});

await test('[RF-PAG-01] cobro parcial válido: una fila de cobro, salida con cobrado_neto ya incluido y saldo', async () => {
  const id = await crearPedido();
  const mov = await movimientos();
  const r = ok(await aplicar(cobroOp({ pedido_id: id, valor: 10000, referencia: 'Nequi 123' })));
  assert.equal(r.pedido_id, id);
  assert.equal(num(r.valor), 10000);
  assert.equal(num(r.cobrado_neto), 10000);
  assert.equal(num(r.saldo), 30000);
  const filas = await cobrosDe(id);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].id, r.pago_id);
  assert.equal(filas[0].medio, 'nequi');
  assert.equal(filas[0].referencia, 'Nequi 123');
  assert.equal(num(filas[0].valor), 10000);
  assert.equal((await one(`select estado from pedidos_venta where id=$1`, [id])).estado, 'recibido'); // no cambia el estado
  assert.equal(await movimientos(), mov);                                                              // ni el stock
});

await test('[RF-PAG-05] un segundo cobro en confirmado deja el saldo en 0', async () => {
  const id = await crearPedido();
  ok(await aplicar(cobroOp({ pedido_id: id, valor: 15000 })));
  await forzar(id, 'confirmado');
  const r = ok(await aplicar(cobroOp({ pedido_id: id, valor: 25000, medio: 'efectivo' })));
  assert.equal(num(r.cobrado_neto), 40000);
  assert.equal(num(r.saldo), 0);
  assert.equal((await cobrosDe(id)).length, 2);
});

await test('[RN-PAG-02] E_SOBREPAGO si el cobro pasa del total, sin fila nueva', async () => {
  const id = await crearPedido();
  ok(await aplicar(cobroOp({ pedido_id: id, valor: 30000 })));
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 10001 })), 'E_SOBREPAGO');
  assert.equal((await cobrosDe(id)).length, 1);
});

await test('[RF-PAG-01] pedido_id ausente o ilegible → DATOS_INVALIDOS; inexistente o borrado → E_REF', async () => {
  falla(await aplicar(cobroOp({ valor: 1000 })), 'DATOS_INVALIDOS');
  falla(await aplicar(cobroOp({ pedido_id: 'no-es-uuid', valor: 1000 })), 'DATOS_INVALIDOS');
  falla(await aplicar(cobroOp({ pedido_id: uid(4040), valor: 1000 })), 'E_REF');
  const id = await crearPedido();
  await db.query(`update pedidos_venta set deleted_at = now() where id=$1`, [id]);
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000 })), 'E_REF');
});

await test('[RF-PAG-01] id del pago que no es uuid → DATOS_INVALIDOS', async () => {
  const id = await crearPedido();
  falla(await aplicar(cobroOp({ pedido_id: id, id: 'abc', valor: 1000 })), 'DATOS_INVALIDOS');
  const r = ok(await aplicar(cobroOp({ pedido_id: id, id: '', valor: 1000 })));     // vacío = ausente
  assert.ok(r.pago_id);
});

await test('[RF-PAG-01] valor como texto numérico se acepta (como 0017); referencia en blanco queda nula', async () => {
  const id = await crearPedido();
  const r = ok(await aplicar(cobroOp({ pedido_id: id, valor: '12000', referencia: '   ' })));
  assert.equal(num(r.valor), 12000);
  assert.equal((await one(`select referencia from pagos where id=$1`, [r.pago_id])).referencia, null);
});

await test('[RF-PAG-01] valor ausente, texto, 0, negativo, con decimales, NaN o infinito → DATOS_INVALIDOS', async () => {
  const id = await crearPedido();
  for (const valor of [undefined, 'abc', 0, -5, 10.5, 'NaN', 'Infinity', '-Infinity']) {
    falla(await aplicar(cobroOp({ pedido_id: id, valor })), 'DATOS_INVALIDOS');
  }
  assert.equal((await cobrosDe(id)).length, 0);
});

await test('[RF-PAG-01] medio ausente o fuera de la lista → DATOS_INVALIDOS', async () => {
  const id = await crearPedido();
  falla(await aplicar(op('pago.cobrar', { pedido_id: id, valor: 1000 })), 'DATOS_INVALIDOS');
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000, medio: 'bitcoin' })), 'DATOS_INVALIDOS');
});

await test('[RF-PAG-01] fecha: formato inválido (-infinity, epoch, 2026/11/18) → DATOS_INVALIDOS; pasada mañana → E_FECHA', async () => {
  const id = await crearPedido();
  for (const fecha of ['-infinity', 'epoch', 'yesterday', '2026/11/18']) {
    falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000, fecha })), 'DATOS_INVALIDOS');
  }
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000, fecha: await diaMas(2) })), 'E_FECHA');
  assert.equal((await cobrosDe(id)).length, 0);
});

await test('[RF-PAG-01] fecha válida se guarda a medianoche de Bogotá; sin fecha o en blanco se guarda now()', async () => {
  const id = await crearPedido();
  const ayer = await diaMas(-1);
  const a = ok(await aplicar(cobroOp({ pedido_id: id, valor: 1000, fecha: ayer })));
  const fa = await one(`select (fecha at time zone 'America/Bogota')::text f from pagos where id=$1`, [a.pago_id]);
  assert.equal(fa.f, `${ayer} 00:00:00`);
  ok(await aplicar(cobroOp({ pedido_id: id, valor: 1000, fecha: await diaMas(1) })));    // mañana se acepta
  for (const fecha of [undefined, '', '  ']) {
    const r = ok(await aplicar(cobroOp({ pedido_id: id, valor: 1000, fecha })));
    const f = await one(`select (fecha at time zone 'America/Bogota')::date::text d, now() - fecha < interval '1 minute' reciente
                         from pagos where id=$1`, [r.pago_id]);
    assert.equal(f.d, await hoyBogota());
    assert.equal(f.reciente, true);
  }
});

await test('[RF-PAG-01] pagado_por: socio se guarda; vacío = ausente; uuid que no es socio → E_REF', async () => {
  const id = await crearPedido();
  const a = ok(await aplicar(cobroOp({ pedido_id: id, valor: 1000, pagado_por: USER_A })));
  assert.equal((await one(`select pagado_por from pagos where id=$1`, [a.pago_id])).pagado_por, USER_A);
  const b = ok(await aplicar(cobroOp({ pedido_id: id, valor: 1000, pagado_por: '' })));
  assert.equal((await one(`select pagado_por from pagos where id=$1`, [b.pago_id])).pagado_por, null);
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000, pagado_por: uid(777) })), 'E_REF');
  falla(await aplicar(cobroOp({ pedido_id: id, valor: 1000, pagado_por: 'no-es-uuid' })), 'DATOS_INVALIDOS');
});

await test('[RN-PAG-02] E_ESTADO en finalizado, cancelado y devuelto (nunca ERROR_INTERNO), sin fila nueva', async () => {
  const fin = await finalizado();
  const antes = (await cobrosDe(fin)).length;
  falla(await aplicar(cobroOp({ pedido_id: fin, valor: 1 })), 'E_ESTADO');
  const dev = await finalizado();
  await forzar(dev, 'devuelto', 'llegó dañado');
  falla(await aplicar(cobroOp({ pedido_id: dev, valor: 1 })), 'E_ESTADO');
  const can = await crearPedido();
  await forzar(can, 'cancelado', 'el cliente desistió');
  falla(await aplicar(cobroOp({ pedido_id: can, valor: 1000 })), 'E_ESTADO');
  assert.equal((await cobrosDe(fin)).length, antes);
  assert.equal((await cobrosDe(can)).length, 0);
});

await test('[RF-PAG-01] orden de validación: pedido → valor/medio → fecha → pagado_por → estado → sobrepago', async () => {
  falla(await aplicar(cobroOp({ pedido_id: uid(4041), valor: 0 })), 'E_REF');                 // pedido antes que valor
  // id y pagado_por se convierten en su paso, no en el declare (PLAN §4.3, paso 2): el pedido va antes.
  falla(await aplicar(cobroOp({ pedido_id: uid(4042), id: 'abc', valor: 1000 })), 'E_REF');
  falla(await aplicar(cobroOp({ pedido_id: uid(4043), valor: 1000, pagado_por: 'x' })), 'E_REF');
  const abierto = await crearPedido();
  falla(await aplicar(cobroOp({ pedido_id: abierto, valor: 1000, medio: 'bitcoin', fecha: await diaMas(5) })), 'DATOS_INVALIDOS'); // medio antes que fecha
  falla(await aplicar(cobroOp({ pedido_id: abierto, valor: 1000, fecha: await diaMas(5), pagado_por: uid(779) })), 'E_FECHA');   // fecha antes que pagado_por
  const can = await crearPedido();
  await forzar(can, 'cancelado', 'desistió');
  falla(await aplicar(cobroOp({ pedido_id: can, valor: 0 })), 'DATOS_INVALIDOS');             // valor antes que estado
  falla(await aplicar(cobroOp({ pedido_id: can, valor: 1000, fecha: await diaMas(5) })), 'E_FECHA'); // fecha antes que estado
  falla(await aplicar(cobroOp({ pedido_id: can, valor: 1000, pagado_por: uid(778) })), 'E_REF');     // pagado_por antes que estado
  const fin = await finalizado();
  falla(await aplicar(cobroOp({ pedido_id: fin, valor: 999999 })), 'E_ESTADO');               // estado antes que sobrepago
});

await test('[RF-PAG-01] idempotencia: el mismo op_id reenviado da ya_aplicada y no duplica el cobro', async () => {
  const id = await crearPedido();
  const o = cobroOp({ pedido_id: id, valor: 5000 });
  const r1 = await aplicar(o);
  assert.equal(r1.status, 'ok');
  const r2 = await aplicar(o);
  assert.equal(r2.status, 'ya_aplicada');
  assert.deepEqual(r2.resultado, r1.resultado);
  assert.equal((await cobrosDe(id)).length, 1);
});

await test('[RF-PAG-01] el mismo id con otro op_id (cobro parcial) da E_DUPLICADO y queda una sola fila', async () => {
  const id = await crearPedido();
  const pagoId = nuevoId();
  ok(await aplicar(cobroOp({ pedido_id: id, id: pagoId, valor: 10000 })));
  falla(await aplicar(cobroOp({ pedido_id: id, id: pagoId, valor: 10000 })), 'E_DUPLICADO');
  assert.equal((await cobrosDe(id)).length, 1);
});

console.log(`\n${passed} pruebas pasaron${process.exitCode ? ' (hay fallas)' : ''}`);
