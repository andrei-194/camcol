// Pruebas de la migración 0021_total_al_peso.sql en Postgres real (PGlite). Ejecutar: npm run test:db
// T-M1-22 (CAM-117) · RN-VEN-06, D-029: el total del pedido de venta va en pesos enteros. Contrato: PLAN §4.3.
// Los datos «previos» se crean con 0001-0020 y 0021 se aplica después.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const PREVIAS = ['0001_core.sql', '0002_sync.sql', '0003_aplicar_ops.sql', '0006_fix_touch_padre.sql', '0007_op_tercero.sql',
  '0008_op_compra.sql', '0010_op_pedido_venta.sql', '0011_candado_finalizados.sql', '0012_compra_apertura.sql',
  '0013_cerrar_escritura_directa.sql', '0015_validaciones_pedido.sql', '0016_movimientos_solo_internos.sql',
  '0017_reembolsos.sql', '0018_ops_orden_compra.sql', '0019_ops_pedido_venta.sql', '0020_op_pago_cobrar.sql'];
const NUEVA = '0021_total_al_peso.sql';
const url = (f) => new URL(`../../supabase/migrations/${f}`, import.meta.url);
const migracion = (f) => readFileSync(url(f), 'utf8');

const uid = (n) => `ffffffff-0000-0000-0000-${String(n).padStart(12, '0')}`;
let contador = 1000;
const nuevoId = () => uid(++contador);
const num = (v) => Number(v);

// Base de datos con las migraciones previas y los datos comunes. Se usa dos veces: la principal y la del aborto.
async function montar() {
  const db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of PREVIAS) await db.exec(migracion(f));
  const USER_A = '00000000-0000-0000-0000-00000000000a';
  await db.exec(`
    insert into auth.users (id) values ('${USER_A}');
    insert into miembros (user_id, nombre) values ('${USER_A}', 'Socio A');
    select set_config('request.jwt.claim.sub', '${USER_A}', false);
  `);
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  const CLI = uid(900);
  await db.exec(`insert into terceros (id, nombre, es_cliente, telefono, consentimiento_datos, consentimiento_en)
                 values ('${CLI}', 'Marta Gómez', true, '3001112233', true, now())`);
  const PUBLICA = (await one(`select id from listas_precio where es_publica`)).id;
  const prod = (await one(`insert into productos (nombre, categoria) values ('Café', 'Café') returning id`)).id;
  const art = async (nombre, precio) => {
    const a = (await one(
      `insert into articulos (producto_id, nombre, presentacion_cantidad, presentacion_unidad, tasa_impuesto)
       values ($1, $2, 500, 'g', 0) returning id`, [prod, nombre])).id;
    await q(`insert into precios (lista_id, articulo_id, precio, cantidad_minima) values ($1,$2,$3,1)`, [PUBLICA, a, precio]);
    await q(`insert into movimientos_inventario (articulo_id, tipo, cantidad, costo_unitario, motivo) values ($1,'ajuste',1000,9000,'inicial')`, [a]);
    return a;
  };
  const A = await art('Artículo de 14.999', 14999);    // 5 % de descuento → 14.249,05
  const M = await art('Artículo de 28.499', 28499);    // 50 % de descuento → 14.249,50
  const B = await art('Artículo de 14.248,60', 14248.6);
  const C = await art('Artículo de 20.000', 20000);

  const aplicar = async (tipo, datos) =>
    (await one(`select aplicar_ops($1::jsonb) r`, [JSON.stringify([{ op_id: nuevoId(), tipo, datos }])])).r.resultados[0];
  const ok = (r) => { assert.equal(r.status, 'ok', JSON.stringify(r)); return r.resultado; };
  const crear = async (items, extra = {}) => ok(await aplicar('pedido_venta.crear',
    { pedido: { cliente_id: CLI, entrega_tipo: 'recoge', ...extra }, items })).pedido_id;
  const centavos = (extra) => crear([{ articulo_id: A, cantidad: 1, descuento_pct: 5 }], extra);
  const forzar = (id, estado, motivo = null) => q(`update pedidos_venta set estado=$2, motivo_estado=$3 where id=$1`, [id, estado, motivo]);
  const cobrarSql = (id, valor) => q(`insert into pagos (direccion, pedido_venta_id, medio, valor) values ('cobro',$1,'nequi',$2)`, [id, valor]);
  const fila = (id) => one(`select * from pedidos_venta where id=$1`, [id]);
  const total = async (id) => num((await fila(id)).total);
  return { db, q, one, aplicar, ok, crear, centavos, forzar, cobrarSql, fila, total, A, M, B, C };
}

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✔', name); }
  catch (e) { console.log('  ✖', name, '\n     ', e.message); process.exitCode = 1; }
};

const t = await montar();
const { db, q, one, aplicar, ok, crear, centavos, forzar, cobrarSql, fila, total, A, M, B, C } = t;

// ------------------------------------------------------------------ datos previos a 0021
const abierto = await centavos();
const cancelado = await centavos();
await forzar(cancelado, 'cancelado', 'Ya no lo quiere');
const cerrado = await centavos();
await cobrarSql(cerrado, 14249.05);
await forzar(cerrado, 'confirmado');
await forzar(cerrado, 'finalizado');

const hayNueva = existsSync(url(NUEVA));
if (hayNueva) await db.exec(migracion(NUEVA));
else console.log(`  (aún no existe ${NUEVA}: las pruebas deben fallar)`);

console.log('\nT-M1-22 · total del pedido de venta al peso');

await test('[RN-VEN-06] 14.249,05 queda en 14.249, con subtotal e impuestos intactos; se cobra completo y se finaliza', async () => {
  const id = await centavos();
  const p = await fila(id);
  assert.deepEqual([num(p.total), num(p.subtotal), num(p.impuestos)], [14249, 14249.05, 0]);
  const cobro = ok(await aplicar('pago.cobrar', { pedido_id: id, medio: 'efectivo', valor: 14249 }));
  assert.equal(num(cobro.saldo), 0);
  ok(await aplicar('pedido_venta.cambiar_estado', { pedido_id: id, estado: 'confirmado' }));
  const fin = ok(await aplicar('pedido_venta.cambiar_estado', { pedido_id: id, estado: 'finalizado' }));
  assert.deepEqual([fin.estado, num(fin.total)], ['finalizado', 14249]);
});

await test('[RN-VEN-06] la mitad sube: 14.249,50 queda en 14.250', async () => {
  const id = await crear([{ articulo_id: M, cantidad: 1, descuento_pct: 50 }]);
  const p = await fila(id);
  assert.deepEqual([num(p.total), num(p.subtotal)], [14250, 14249.5]);
});

await test('[RN-VEN-06] editar_items y editar_envio devuelven el total redondeado', async () => {
  const id = await crear([{ articulo_id: C, cantidad: 1 }]);
  const x = ok(await aplicar('pedido_venta.editar_items', { pedido_id: id, items: [{ articulo_id: A, cantidad: 1, descuento_pct: 5 }] }));
  assert.equal(num(x.total), 14249);
  const y = ok(await aplicar('pedido_venta.editar_envio', { pedido_id: id, envio_cobrado: 1000.4 }));
  assert.equal(num(y.total), 15249);                                   // 14.249,05 + 1.000,40 = 15.249,45
});

await test('[RN-VEN-06] editar_items no da E_TOTAL cuando solo el valor sin redondear queda por debajo de lo cobrado', async () => {
  const id = await crear([{ articulo_id: C, cantidad: 1 }]);
  ok(await aplicar('pago.cobrar', { pedido_id: id, medio: 'efectivo', valor: 14249 }));
  const x = ok(await aplicar('pedido_venta.editar_items', { pedido_id: id, items: [{ articulo_id: B, cantidad: 1 }] }));
  assert.equal(num(x.total), 14249);
});

await test('[RN-VEN-06] editar_envio no da E_TOTAL cuando solo el valor sin redondear queda por debajo de lo cobrado', async () => {
  const id = await crear([{ articulo_id: B, cantidad: 1 }], { envio_cobrado: 5000 });
  ok(await aplicar('pago.cobrar', { pedido_id: id, medio: 'efectivo', valor: 14249 }));
  const y = ok(await aplicar('pedido_venta.editar_envio', { pedido_id: id, envio_cobrado: 0 }));
  assert.equal(num(y.total), 14249);
});

await test('[RN-PAG-02] E_TOTAL sigue cuando el total redondeado queda por debajo de lo cobrado', async () => {
  const id = await crear([{ articulo_id: C, cantidad: 1 }]);
  ok(await aplicar('pago.cobrar', { pedido_id: id, medio: 'efectivo', valor: 14250 }));
  const r = await aplicar('pedido_venta.editar_items', { pedido_id: id, items: [{ articulo_id: B, cantidad: 1 }] });
  assert.equal(r.error?.codigo, 'E_TOTAL', JSON.stringify(r));
});

await test('[RN-VEN-06] datos previos: un pedido abierto con centavos queda redondeado', async () => {
  assert.equal(await total(abierto), 14249);
});

await test('[RN-VEN-06] datos previos: un cancelado conserva su total, también al actualizarse después', async () => {
  assert.equal(await total(cancelado), 14249.05);
  await q(`update pedidos_venta set notas = 'x' where id = $1`, [cancelado]);
  assert.equal(await total(cancelado), 14249.05);
});

await test('[RN-VEN-03] un finalizado con centavos conserva su total al cambiar la guía y al devolverlo', async () => {
  assert.equal(await total(cerrado), 14249.05);
  ok(await aplicar('pedido_venta.editar_envio', { pedido_id: cerrado, guia: 'GUIA-1' }));
  assert.equal(await total(cerrado), 14249.05);
  ok(await aplicar('pedido_venta.cambiar_estado', { pedido_id: cerrado, estado: 'devuelto', motivo: 'Llegó roto' }));
  assert.equal(await total(cerrado), 14249.05);
  await q(`update pedidos_venta set notas = 'x' where id = $1`, [cerrado]);   // ya estaba devuelto
  assert.equal(await total(cerrado), 14249.05);
});

await test('[RN-VEN-06] pv_total y las funciones reemplazadas declaran search_path', async () => {
  const filas = await q(`select proname, proconfig from pg_proc where proname in
    ('pv_total','trg_pv_totales','trg_pv_estado','op_pedido_venta_editar_items','op_pedido_venta_editar_envio')`);
  assert.equal(filas.length, 5);
  for (const f of filas) assert.ok((f.proconfig ?? []).some((c) => c.startsWith('search_path=')), f.proname);
});

await test('[RN-VEN-06] con un cobro directo por encima del total redondeado, 0021 falla con E_TOTAL y no aplica nada', async () => {
  assert.ok(hayNueva, `no existe ${NUEVA}`);
  const otra = await montar();
  const id = await otra.centavos();
  await otra.cobrarSql(id, 14249.05);
  await otra.forzar(id, 'confirmado');
  await assert.rejects(otra.db.exec(migracion(NUEVA)), /E_TOTAL/);
  assert.equal(await otra.total(id), 14249.05);
  assert.equal((await otra.q(`select 1 from pg_proc where proname = 'pv_total'`)).length, 0);
});

console.log(`\n${passed} pruebas pasaron${process.exitCode ? ' (hay fallos)' : ''}`);
