// Pruebas de la migración 0019_ops_pedido_venta.sql en Postgres real (PGlite). Ejecutar: npm run test:db
// T-M1-20 (CAM-115) · RF-VEN-05/10, RN-VEN-01/02/04, RN-PAG-03/06, [E11], D-025: ops pedido_venta.cambiar_estado,
// .editar_items y .editar_envio (solo con conexión, D-009). Contrato: PLAN §4.3.
// La concurrencia (bloqueo `for update` del pedido) no se puede probar aquí (una sola conexión): va en
// tests/integration/op_pedido_venta_posterior.test.mjs. Los cobros se insertan por SQL (fixture anterior a `pago.cobrar`, T-M1-21; sigue valiendo).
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
                 '0017_reembolsos.sql', '0018_ops_orden_compra.sql', '0019_ops_pedido_venta.sql']) {
  if (!existsSync(new URL(`../../supabase/migrations/${f}`, import.meta.url))) {
    console.log(`  (aún no existe ${f}: las pruebas de las ops de pedido de venta deben fallar)`);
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

const uid = (n) => `dddddddd-0000-0000-0000-${String(n).padStart(12, '0')}`;
let contador = 1000;
const nuevoId = () => uid(++contador);
const aplicar = async (op) => (await one(`select aplicar_ops($1::jsonb) r`, [JSON.stringify([op])])).r.resultados[0];
const op = (tipo, datos, op_id = nuevoId()) => ({ op_id, tipo, datos });
const estadoOp = (datos, op_id) => op('pedido_venta.cambiar_estado', datos, op_id);
const itemsOp = (datos, op_id) => op('pedido_venta.editar_items', datos, op_id);
const envioOp = (datos, op_id) => op('pedido_venta.editar_envio', datos, op_id);
const codigo = (r) => r.error?.codigo;
const ok = (r) => { assert.equal(r.status, 'ok', JSON.stringify(r)); return r.resultado; };
const falla = (r, cod) => { assert.equal(codigo(r), cod, JSON.stringify(r)); return r; };

// ------------------------------------------------------------------ datos base
const CLI = uid(900);
await db.exec(`insert into terceros (id, nombre, es_cliente, telefono, consentimiento_datos, consentimiento_en)
               values ('${CLI}', 'Marta Gómez', true, '3001112233', true, now())`);
const PUBLICA = (await one(`select id from listas_precio where es_publica`)).id;
const prod = (await one(`insert into productos (nombre, categoria) values ('Café', 'Café') returning id`)).id;
const art = async (nombre, precioLista, tasa = 0) => {
  const a = (await one(
    `insert into articulos (producto_id, nombre, presentacion_cantidad, presentacion_unidad, tasa_impuesto)
     values ($1, $2, 500, 'g', $3) returning id`, [prod, nombre, tasa])).id;
  if (precioLista != null) await db.query(`insert into precios (lista_id, articulo_id, precio, cantidad_minima) values ($1,$2,$3,1)`, [PUBLICA, a, precioLista]);
  return a;
};
const CAFE = await art('Café Jardín 250 g', 15000);       // "Llévate 2": 14.000 c/u (D-007)
await db.query(`insert into precios (lista_id, articulo_id, precio, cantidad_minima) values ($1,$2,14000,2)`, [PUBLICA, CAFE]);
const CREMA = await art('Crema de cacao 120 g', 22000);
const OTRO = await art('Otro de 22.000', 22000);
const GRAVADO = await art('Artículo con IVA', 10000, 19);
const SIN_STOCK = await art('Artículo sin stock', 5000);
const SIN_PRECIO = await art('Artículo sin precio', null);

// ------------------------------------------------------------------ fixtures (por SQL, independientes de las ops nuevas)
const crearPedido = async (items, extra = {}) => {
  const r = await aplicar(op('pedido_venta.crear', { pedido: { cliente_id: CLI, ...extra }, items }));
  const x = ok(r);
  return { id: x.pedido_id, items: x.item_ids, total: num(x.total) };
};
const forzar = (id, estado, motivo = null) => db.query(`update pedidos_venta set estado=$2, motivo_estado=$3 where id=$1`, [id, estado, motivo]);
const cobrar = (id, valor) => db.query(`insert into pagos (direccion, pedido_venta_id, medio, valor) values ('cobro',$1,'nequi',$2)`, [id, valor]);
const stock = (art, n) => db.query(`insert into movimientos_inventario (articulo_id, tipo, cantidad, costo_unitario, motivo) values ($1,'ajuste',$2,9000,'inicial')`, [art, n]);
const fisico = async (a) => num((await one(`select coalesce(sum(cantidad),0) s from movimientos_inventario where articulo_id=$1`, [a])).s);
const fila = (id) => one(`select * from pedidos_venta where id=$1`, [id]);
const itemsDe = (id) => q(`select * from pedidos_venta_items where pedido_id=$1 order by id`, [id]);
const comprometido = async (a) => num((await one(`select coalesce(comprometido,0) c from v_stock where articulo_id=$1`, [a]))?.c ?? 0);
const eventos = (id) => q(`select estado_anterior, estado_nuevo, motivo from eventos_estado where entidad='pedido_venta' and entidad_id=$1 order by id`, [id]);

// Pedido listo para finalizar: CAFE x2 = 28.000, flete 8.000, cobro completo y stock.
const listoParaFinalizar = async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 2 }], { envio_costo: 8000 });
  await stock(CAFE, 10);
  await cobrar(p.id, p.total);
  await forzar(p.id, 'confirmado');
  return p;
};
const finalizado = async () => { const p = await listoParaFinalizar(); await forzar(p.id, 'finalizado'); return p; };

console.log('\nT-M1-20 · pedido_venta.cambiar_estado / .editar_items / .editar_envio');

await test('[RF-VEN-05] los tres tipos están registrados en tipos_op', async () => {
  const t = await q(`select tipo, funcion from tipos_op where tipo like 'pedido_venta.%' order by tipo`);
  const por = Object.fromEntries(t.map((x) => [x.tipo, x.funcion]));
  assert.equal(por['pedido_venta.cambiar_estado'], 'op_pedido_venta_cambiar_estado');
  assert.equal(por['pedido_venta.editar_items'], 'op_pedido_venta_editar_items');
  assert.equal(por['pedido_venta.editar_envio'], 'op_pedido_venta_editar_envio');
});

// ------------------------------------------------------------------ reglas comunes
console.log('\n  reglas comunes');

await test('pedido_id ausente o que no es uuid → DATOS_INVALIDOS; inexistente o borrado → E_REF (las tres ops)', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  await db.query(`update pedidos_venta set deleted_at = now() where id = $1`, [p.id]);
  const casos = [
    ['pedido_venta.cambiar_estado', { estado: 'confirmado' }],
    ['pedido_venta.editar_items', { items: [{ articulo_id: CAFE, cantidad: 1 }] }],
    ['pedido_venta.editar_envio', { guia: 'X' }],
  ];
  for (const [tipo, datos] of casos) {
    falla(await aplicar(op(tipo, datos)), 'DATOS_INVALIDOS');
    falla(await aplicar(op(tipo, { ...datos, pedido_id: 'no-es-uuid' })), 'DATOS_INVALIDOS');
    falla(await aplicar(op(tipo, { ...datos, pedido_id: uid(777) })), 'E_REF');
    falla(await aplicar(op(tipo, { ...datos, pedido_id: p.id })), 'E_REF');
  }
});

await test('idempotencia: el mismo op_id no repite el efecto (ya_aplicada con el resultado guardado)', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const o = estadoOp({ pedido_id: p.id, estado: 'confirmado' });
  const r1 = await aplicar(o);
  const r2 = await aplicar(o);
  assert.equal(r1.status, 'ok', JSON.stringify(r1));
  assert.equal(r2.status, 'ya_aplicada', JSON.stringify(r2));
  assert.equal((await eventos(p.id)).length, 1);
});

// ------------------------------------------------------------------ cambiar_estado
console.log('\n  cambiar_estado');

await test('[RF-VEN-05][RN-VEN-01] confirmar: recibido → confirmado reserva (comprometido), deja evento y devuelve {pedido_id, estado, total}', async () => {
  const p = await crearPedido([{ articulo_id: SIN_STOCK, cantidad: 3 }]);
  assert.equal(await comprometido(SIN_STOCK), 0, 'un pedido recibido no reserva');
  const x = ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado' })));
  assert.deepEqual(Object.keys(x).sort(), ['estado', 'pedido_id', 'total']);
  assert.equal(x.estado, 'confirmado');
  assert.equal(num(x.total), 15000);
  assert.equal(await comprometido(SIN_STOCK), 3);
  assert.deepEqual(await eventos(p.id), [{ estado_anterior: 'recibido', estado_nuevo: 'confirmado', motivo: null }]);
});

await test('[RN-VEN-01] confirmar un pedido sin ítems → DATOS_INVALIDOS', async () => {
  const id = uid(801);
  await db.query(`insert into pedidos_venta (id, cliente_id, estado) values ($1,$2,'recibido')`, [id, CLI]);
  falla(await aplicar(estadoOp({ pedido_id: id, estado: 'confirmado' })), 'DATOS_INVALIDOS');
});

await test('destino fuera de la lista (recibido, vacío, basura, ausente) → DATOS_INVALIDOS', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  for (const estado of ['recibido', '', 'foo', null]) falla(await aplicar(estadoOp({ pedido_id: p.id, estado })), 'DATOS_INVALIDOS');
  falla(await aplicar(estadoOp({ pedido_id: p.id })), 'DATOS_INVALIDOS');
  assert.equal((await fila(p.id)).estado, 'recibido');
});

await test('transición que no está en la tabla o repetir el estado → E_ESTADO', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })), 'E_ESTADO');      // recibido → finalizado
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'devuelto', motivo: 'x' })), 'E_ESTADO');
  ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado' })));
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado' })), 'E_ESTADO');       // repetir
  const f = await finalizado();
  falla(await aplicar(estadoOp({ pedido_id: f.id, estado: 'cancelado', motivo: 'x' })), 'E_ESTADO');   // finalizado → cancelado
});

await test('[RN-VEN-02] cancelar exige motivo (no vacío tras btrim): sin motivo → DATOS_INVALIDOS', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  for (const motivo of [undefined, '', '   ']) falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'cancelado', motivo })), 'DATOS_INVALIDOS');
  assert.equal((await fila(p.id)).estado, 'recibido');
});

await test('[RN-VEN-02] cancelar un confirmado libera la reserva, no mueve stock, guarda el motivo en el evento y lo deja en nulo', async () => {
  const p = await crearPedido([{ articulo_id: OTRO, cantidad: 2 }]);
  ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado' })));
  assert.equal(await comprometido(OTRO), 2);
  const antes = await fisico(OTRO);
  const x = ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'cancelado', motivo: 'El cliente ya no lo quiere' })));
  assert.equal(x.estado, 'cancelado');
  assert.equal(await comprometido(OTRO), 0);
  assert.equal(await fisico(OTRO), antes);
  const ev = await eventos(p.id);
  assert.equal(ev.at(-1).estado_nuevo, 'cancelado');
  assert.equal(ev.at(-1).motivo, 'El cliente ya no lo quiere');
  assert.equal((await fila(p.id)).motivo_estado, null);
});

await test('[E16][RN-PAG-06] cancelar con un cobro parcial SÍ cambia el estado y queda en v_por_reembolsar', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 2 }]);        // 28.000
  ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado' })));
  await cobrar(p.id, 10000);
  const x = ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'cancelado', motivo: 'Cambió de idea' })));
  assert.equal(x.estado, 'cancelado');
  const v = await one(`select por_reembolsar from v_por_reembolsar where pedido_id=$1`, [p.id]);
  assert.equal(num(v.por_reembolsar), 10000);
});

await test('el motivo solo se guarda en cancelado y devuelto: en confirmar la op no lo escribe', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'confirmado', motivo: 'no debería guardarse' })));
  assert.equal((await eventos(p.id))[0].motivo, null);
  assert.equal((await fila(p.id)).motivo_estado, null);
});

await test('[RF-VEN-05] finalizar: E_ENVIO (transportadora con envio_costo ≤ 0) se comprueba antes que E_PAGO', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);            // sin cobro y sin flete
  await forzar(p.id, 'confirmado');
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })), 'E_ENVIO');
});

await test('[RN-VEN-05] finalizar: E_PAGO (cobrado < total) se comprueba antes que E_STOCK', async () => {
  const p = await crearPedido([{ articulo_id: SIN_STOCK, cantidad: 1 }], { entrega_tipo: 'propia' });   // sin cobro y sin stock
  await forzar(p.id, 'confirmado');
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })), 'E_PAGO');
  await cobrar(p.id, 4000);                                                      // parcial: sigue faltando
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })), 'E_PAGO');
});

await test('[RN-INV-01] finalizar: E_STOCK cuando el stock físico no alcanza (por artículo)', async () => {
  const p = await crearPedido([{ articulo_id: SIN_STOCK, cantidad: 2 }], { entrega_tipo: 'recoge' });
  await cobrar(p.id, p.total);
  await forzar(p.id, 'confirmado');
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })), 'E_STOCK');
  assert.equal((await fila(p.id)).estado, 'confirmado');
});

await test('[RF-VEN-05][RN-VEN-03] finalizar: movimientos de venta, costo y finalizado_en fijados por el servidor, libera la reserva', async () => {
  const p = await listoParaFinalizar();
  const antes = await fisico(CAFE);
  const x = ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado' })));
  assert.equal(x.estado, 'finalizado');
  assert.equal(await fisico(CAFE), antes - 2);
  const f = await fila(p.id);
  assert.ok(f.finalizado_en);
  assert.ok((await itemsDe(p.id)).every((i) => i.costo_unitario != null));
  const ev = await eventos(p.id);
  assert.equal(ev.at(-1).estado_nuevo, 'finalizado');
});

await test('[RF-VEN-05] finalizar no necesita que la op reciba datos de envío: usa los guardados (entrega propia sin flete)', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }], { entrega_tipo: 'propia' });
  await stock(CAFE, 5);
  await cobrar(p.id, p.total);
  await forzar(p.id, 'confirmado');
  ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'finalizado', entrega_tipo: 'transportadora', envio_costo: 0 })));   // campos ajenos: se ignoran
  assert.equal((await fila(p.id)).entrega_tipo, 'propia');
});

await test('[E11][RN-VEN-02] devolver un finalizado: motivo obligatorio, repone stock al costo de la finalización y queda por reembolsar', async () => {
  const p = await finalizado();
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'devuelto' })), 'DATOS_INVALIDOS');
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'devuelto', motivo: '  ' })), 'DATOS_INVALIDOS');
  const antes = await fisico(CAFE);
  const x = ok(await aplicar(estadoOp({ pedido_id: p.id, estado: 'devuelto', motivo: 'Llegó dañado' })));
  assert.equal(x.estado, 'devuelto');
  assert.equal(await fisico(CAFE), antes + 2);
  const mov = await one(`select m.costo_unitario c, i.costo_unitario ci from movimientos_inventario m join pedidos_venta_items i on i.id = m.pedido_venta_item_id
                          where m.tipo='devolucion_cliente' and i.pedido_id=$1`, [p.id]);
  assert.ok(mov.ci != null);
  assert.equal(num(mov.c), num(mov.ci), 'repone al costo con que se finalizó');
  assert.equal(num((await one(`select por_reembolsar from v_por_reembolsar where pedido_id=$1`, [p.id])).por_reembolsar), p.total);
});

await test('devolver solo desde finalizado: desde confirmado → E_ESTADO', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  await forzar(p.id, 'confirmado');
  falla(await aplicar(estadoOp({ pedido_id: p.id, estado: 'devuelto', motivo: 'x' })), 'E_ESTADO');
});

await test('red de seguridad: sin la op, el trigger también rechaza finalizar sin pago (mensaje sin código)', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }], { envio_costo: 3000 });
  await forzar(p.id, 'confirmado');
  await assert.rejects(() => forzar(p.id, 'finalizado'), /no está pagado/i);
});

// ------------------------------------------------------------------ editar_items
console.log('\n  editar_items');

await test('[RF-VEN-10] recibido: reemplaza la lista (actualiza, crea y borra) y devuelve totales, item_ids en orden y advertencias', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }, { articulo_id: CREMA, cantidad: 1 }]);
  const [cafeId] = p.items;
  const nuevoId1 = nuevoId();
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [
    { id: cafeId, articulo_id: CAFE, cantidad: 2 },
    { id: nuevoId1, articulo_id: GRAVADO, cantidad: 1 },
  ] })));
  assert.deepEqual(x.item_ids, [cafeId, nuevoId1]);
  assert.equal(num(x.subtotal), 28000 + 10000);
  assert.equal(num(x.impuestos), 1900);
  assert.equal(num(x.total), 39900);
  assert.ok(Array.isArray(x.advertencias));
  const filas = await itemsDe(p.id);
  assert.equal(filas.length, 2, 'CREMA se borró');
  assert.equal(num(filas.find((i) => i.id === cafeId).precio_lista), 14000, 'cantidad 2 → escalón (D-007)');
  assert.equal(filas.find((i) => i.id === nuevoId1).articulo_id, GRAVADO, 'id desconocido = ítem nuevo con ese id');
});

await test('[RF-VEN-10] en confirmado ajusta la reserva (comprometido) sin que la op la toque', async () => {
  const p = await crearPedido([{ articulo_id: SIN_STOCK, cantidad: 2 }]);
  await forzar(p.id, 'confirmado');
  const antes = await comprometido(SIN_STOCK);
  ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: SIN_STOCK, cantidad: 5 }] })));
  assert.equal(await comprometido(SIN_STOCK), antes + 3);
});

await test('[D-025] reprecio parcial: el ítem que mantiene artículo y cantidad conserva su precio de lista; el nuevo usa el vigente', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);            // 15.000
  await db.query(`update precios set precio = 16000 where articulo_id = $1 and cantidad_minima = 1`, [CAFE]);
  try {
    const nuevo = nuevoId();
    ok(await aplicar(itemsOp({ pedido_id: p.id, items: [
      { id: p.items[0], articulo_id: CAFE, cantidad: 1 },
      { id: nuevo, articulo_id: OTRO, cantidad: 1 },
    ] })));
    const filas = await itemsDe(p.id);
    assert.equal(num(filas.find((i) => i.id === p.items[0]).precio_lista), 15000, 'conserva');
    assert.equal(num(filas.find((i) => i.id === nuevo).precio_lista), 22000, 'nuevo: precio vigente');
    // Si cambia la cantidad, se vuelve a preciar con el precio vigente.
    ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: CAFE, cantidad: 3 }] })));
    assert.equal(num((await itemsDe(p.id))[0].precio_lista), 14000, 'cantidad 3 → escalón de 2 (14.000), no el 15.000 guardado');
  } finally {
    await db.query(`update precios set precio = 15000 where articulo_id = $1 and cantidad_minima = 1`, [CAFE]);
  }
});

await test('precio_unitario = round(precio_lista·(1−descuento_pct/100), 2) en todos los ítems', async () => {
  const p = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }]);
  ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: CREMA, cantidad: 1, descuento_pct: 10 }] })));
  const i = (await itemsDe(p.id))[0];
  assert.equal(num(i.precio_lista), 22000);
  assert.equal(num(i.precio_unitario), 19800);
  assert.equal(num(i.descuento_pct), 10);
});

await test('estado: solo recibido y confirmado; finalizado, cancelado y devuelto → E_ESTADO', async () => {
  const f = await finalizado();
  const c = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  await forzar(c.id, 'cancelado', 'x');
  for (const id of [f.id, c.id]) {
    falla(await aplicar(itemsOp({ pedido_id: id, items: [{ articulo_id: CAFE, cantidad: 1 }] })), 'E_ESTADO');
  }
});

await test('validaciones de campos: items vacío, cantidad ≤ 0, descuento_pct fuera de 0-100, artículo inexistente, sin precio', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const intenta = (items) => aplicar(itemsOp({ pedido_id: p.id, items }));
  falla(await intenta([]), 'DATOS_INVALIDOS');
  falla(await intenta(null), 'DATOS_INVALIDOS');
  falla(await intenta([{ articulo_id: CAFE, cantidad: 0 }]), 'DATOS_INVALIDOS');
  falla(await intenta([{ articulo_id: CAFE, cantidad: 1, descuento_pct: 101 }]), 'DATOS_INVALIDOS');
  falla(await intenta([{ articulo_id: CAFE, cantidad: 1, descuento_pct: -1 }]), 'DATOS_INVALIDOS');
  falla(await intenta([{ articulo_id: uid(778), cantidad: 1 }]), 'E_REF');
  falla(await intenta([{ articulo_id: SIN_PRECIO, cantidad: 1 }]), 'E_PRECIO');
  assert.equal((await itemsDe(p.id)).length, 1, 'nada se escribió');
});

await test('articulo_id repetido, id repetido → DATOS_INVALIDOS; id de un ítem de otro pedido → E_REF', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const otro = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }]);
  const intenta = (items) => aplicar(itemsOp({ pedido_id: p.id, items }));
  falla(await intenta([{ articulo_id: CAFE, cantidad: 1 }, { articulo_id: CAFE, cantidad: 2 }]), 'DATOS_INVALIDOS');
  const repetido = nuevoId();
  falla(await intenta([{ id: repetido, articulo_id: CAFE, cantidad: 1 }, { id: repetido, articulo_id: CREMA, cantidad: 1 }]), 'DATOS_INVALIDOS');
  falla(await intenta([{ id: otro.items[0], articulo_id: CREMA, cantidad: 1 }]), 'E_REF');
  assert.equal((await itemsDe(otro.id)).length, 1, 'el pedido ajeno no se tocó');
});

await test('[RF-VEN-03] el descuento efectivo (enviado o guardado) no puede superar el subtotal resultante → DATOS_INVALIDOS', async () => {
  const p = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }], { descuento_valor: 12000 });
  // Sin descuento_valor, el guardado (12.000) supera el subtotal nuevo (10.000).
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: GRAVADO, cantidad: 1 }] })), 'DATOS_INVALIDOS');
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: GRAVADO, cantidad: 1 }], descuento_valor: 10001 })), 'DATOS_INVALIDOS');
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: GRAVADO, cantidad: 1 }], descuento_valor: -1 })), 'DATOS_INVALIDOS');
  assert.equal(num((await fila(p.id)).descuento_valor), 12000, 'nada cambió');
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: GRAVADO, cantidad: 1 }], descuento_valor: 3000 })));
  assert.equal(num(x.total), 10000 - 3000 + 1900);
});

await test('[RN-PAG-01] E_TOTAL: el total resultante no puede quedar por debajo del cobrado neto', async () => {
  const p = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }]);          // 22.000
  await forzar(p.id, 'confirmado');
  await cobrar(p.id, 20000);
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: GRAVADO, cantidad: 1 }] })), 'E_TOTAL');   // 11.900 < 20.000
  assert.equal(num((await fila(p.id)).total), 22000);
  assert.equal((await itemsDe(p.id)).length, 1);
});

await test('[RN-PAG-01] cobro parcial y cambio del ítem A por el B (mismo valor): no hay E_TOTAL en un paso intermedio', async () => {
  const p = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }]);          // 22.000
  await forzar(p.id, 'confirmado');
  await cobrar(p.id, 20000);
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ articulo_id: OTRO, cantidad: 1 }] })));
  assert.equal(num(x.total), 22000);
  const filas = await itemsDe(p.id);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].articulo_id, OTRO);
});

await test('advertencia PRECIO_CAMBIO solo en ítems nuevos o cambiados, con campo precio_unitario', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [
    { id: p.items[0], articulo_id: CAFE, cantidad: 1, precio_unitario: 1 },        // conservado: no avisa
    { articulo_id: CREMA, cantidad: 1, precio_unitario: 1 },                       // nuevo: avisa
  ] })));
  const av = x.advertencias.filter((a) => a.codigo === 'PRECIO_CAMBIO');
  assert.equal(av.length, 1, JSON.stringify(x.advertencias));
  assert.equal(av[0].articulo_id, CREMA);
  assert.equal(av[0].campo, 'precio_unitario');
  assert.equal(num(av[0].precio_enviado), 1);
  assert.equal(num(av[0].precio_actual), 22000);
});

await test('advertencia STOCK: faltante > 0 del artículo nuevo o cambiado, y ninguna del que no cambió', async () => {
  const p = await crearPedido([{ articulo_id: SIN_STOCK, cantidad: 1 }, { articulo_id: CREMA, cantidad: 1 }]);
  await forzar(p.id, 'confirmado');
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [
    { id: p.items[0], articulo_id: SIN_STOCK, cantidad: 3 },                       // cambia: avisa
    { id: p.items[1], articulo_id: CREMA, cantidad: 1 },                           // igual: no avisa
  ] })));
  const av = x.advertencias.filter((a) => a.codigo === 'STOCK');
  assert.deepEqual(av.map((a) => a.articulo_id), [SIN_STOCK], JSON.stringify(x.advertencias));
  assert.ok(num(av[0].faltante) >= 3);
});

await test('idempotencia de editar_items: el reintento con el mismo op_id no duplica ítems', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const o = itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: CAFE, cantidad: 1 }, { articulo_id: CREMA, cantidad: 1 }] });
  assert.equal((await aplicar(o)).status, 'ok');
  assert.equal((await aplicar(o)).status, 'ya_aplicada');
  assert.equal((await itemsDe(p.id)).length, 2);
});

await test('[egm-lite P1][RN-PAG-01] cobro parcial y dos ítems con id que cambian en sentidos opuestos: sin E_TOTAL en un paso intermedio', async () => {
  const p = await crearPedido([{ articulo_id: OTRO, cantidad: 2 }, { articulo_id: CREMA, cantidad: 1 }]);   // 44.000 + 22.000 = 66.000
  await forzar(p.id, 'confirmado');
  await cobrar(p.id, 66000);
  // OTRO baja a 1 (−22.000) y CREMA sube a 3 (+44.000): final 88.000 ≥ cobrado, pero actualizar OTRO primero daría 44.000.
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [
    { id: p.items[0], articulo_id: OTRO, cantidad: 1 },
    { id: p.items[1], articulo_id: CREMA, cantidad: 3 },
  ] })));
  assert.equal(num(x.total), 88000);
});

await test('[egm-lite P2] NaN no pasa por números: cantidad, descuento_pct, descuento_valor, envio_costo y envio_cobrado → DATOS_INVALIDOS', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const it = (extra) => [{ id: p.items[0], articulo_id: CAFE, cantidad: 1, ...extra }];
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: it({ cantidad: 'NaN' }) })), 'DATOS_INVALIDOS');
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: it({ descuento_pct: 'NaN' }) })), 'DATOS_INVALIDOS');
  falla(await aplicar(itemsOp({ pedido_id: p.id, items: it({}), descuento_valor: 'NaN' })), 'DATOS_INVALIDOS');
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_costo: 'NaN' })), 'DATOS_INVALIDOS');
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_cobrado: 'NaN' })), 'DATOS_INVALIDOS');
  const f = await fila(p.id);
  assert.equal(num(f.total), 15000);
  assert.equal(num(f.envio_cobrado), 0);
});

await test('[egm-lite P3] la op calcula con lo que la columna guarda: cantidad a 3 decimales y descuento_pct a 2', async () => {
  const p = await crearPedido([{ articulo_id: CREMA, cantidad: 1 }]);
  const x = ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: CREMA, cantidad: 1.0004, descuento_pct: 10.004 }] })));
  const i = (await itemsDe(p.id))[0];
  assert.equal(num(i.cantidad), 1);
  assert.equal(num(i.descuento_pct), 10);
  assert.equal(num(x.total), 19800, 'el total devuelto es el que quedó guardado');
  assert.equal(num((await fila(p.id)).total), 19800);
  // Un ítem sin cambios (cantidad 1.0004 ≈ 1) conserva su precio de lista: no se reprecia.
  await db.query(`update precios set precio = 23000 where articulo_id = $1`, [CREMA]);
  try {
    ok(await aplicar(itemsOp({ pedido_id: p.id, items: [{ id: p.items[0], articulo_id: CREMA, cantidad: 1.0004, descuento_pct: 10 }] })));
    assert.equal(num((await itemsDe(p.id))[0].precio_lista), 22000);
  } finally {
    await db.query(`update precios set precio = 22000 where articulo_id = $1`, [CREMA]);
  }
});

// ------------------------------------------------------------------ editar_envio
console.log('\n  editar_envio');

await test('[RF-VEN-05] recibido y confirmado: cambia solo las claves que vienen; envio_cobrado entra al total', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);            // 15.000
  const x = ok(await aplicar(envioOp({ pedido_id: p.id, transportadora: 'Servientrega', guia: 'G-123', entrega_tipo: 'transportadora', envio_costo: 8000, envio_cobrado: 5000 })));
  assert.deepEqual(Object.keys(x).sort(), ['entrega_tipo', 'envio_cobrado', 'envio_costo', 'guia', 'pedido_id', 'total', 'transportadora']);
  assert.equal(x.transportadora, 'Servientrega');
  assert.equal(num(x.total), 20000);
  await forzar(p.id, 'confirmado');
  const y = ok(await aplicar(envioOp({ pedido_id: p.id, guia: 'G-456' })));
  assert.equal(y.guia, 'G-456');
  assert.equal(y.transportadora, 'Servientrega', 'lo que no viene no cambia');
  assert.equal(num(y.envio_costo), 8000);
});

await test('null y cadena vacía borran transportadora y guia; null en las demás columnas → DATOS_INVALIDOS', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  ok(await aplicar(envioOp({ pedido_id: p.id, transportadora: 'Coordinadora', guia: 'X1' })));
  const x = ok(await aplicar(envioOp({ pedido_id: p.id, transportadora: null, guia: '' })));
  assert.equal(x.transportadora, null);
  assert.equal(x.guia, null);
  for (const k of ['envio_costo', 'envio_cobrado', 'entrega_tipo']) falla(await aplicar(envioOp({ pedido_id: p.id, [k]: null })), 'DATOS_INVALIDOS');
});

await test('validaciones de valores: envio_* ≥ 0, entrega_tipo de la lista, y al menos una clave editable', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_costo: -1 })), 'DATOS_INVALIDOS');
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_cobrado: -1 })), 'DATOS_INVALIDOS');
  falla(await aplicar(envioOp({ pedido_id: p.id, entrega_tipo: 'dron' })), 'DATOS_INVALIDOS');
  falla(await aplicar(envioOp({ pedido_id: p.id })), 'DATOS_INVALIDOS');
});

await test('cambiar entrega_tipo no limpia transportadora ni guia', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  ok(await aplicar(envioOp({ pedido_id: p.id, transportadora: 'Interrapidísimo', guia: 'Z9' })));
  const x = ok(await aplicar(envioOp({ pedido_id: p.id, entrega_tipo: 'propia' })));
  assert.equal(x.transportadora, 'Interrapidísimo');
  assert.equal(x.guia, 'Z9');
});

await test('[RN-VEN-03] finalizado: transportadora y guia se completan; entrega_tipo, envio_costo y envio_cobrado → E_ESTADO por presencia (aunque el valor sea igual)', async () => {
  const p = await finalizado();
  const x = ok(await aplicar(envioOp({ pedido_id: p.id, transportadora: 'Envía', guia: 'F-1' })));
  assert.equal(x.guia, 'F-1');
  falla(await aplicar(envioOp({ pedido_id: p.id, entrega_tipo: 'transportadora' })), 'E_ESTADO');       // mismo valor guardado
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_costo: 8000 })), 'E_ESTADO');
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_cobrado: 0 })), 'E_ESTADO');
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_costo: -1 })), 'E_ESTADO');                       // el estado se evalúa antes que los valores
  falla(await aplicar(envioOp({ pedido_id: p.id, guia: 'F-2', envio_costo: 8000 })), 'E_ESTADO');
  assert.equal((await fila(p.id)).guia, 'F-1', 'una op que falla no cambia nada');
});

await test('cancelado y devuelto: cualquier clave → E_ESTADO', async () => {
  const c = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  await forzar(c.id, 'cancelado', 'x');
  const d = await finalizado();
  await forzar(d.id, 'devuelto', 'x');
  for (const id of [c.id, d.id]) falla(await aplicar(envioOp({ pedido_id: id, guia: 'Q' })), 'E_ESTADO');
});

await test('[RN-PAG-01] E_TOTAL: bajar envio_cobrado hasta dejar el total por debajo del cobrado neto', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }], { envio_cobrado: 5000 });     // 20.000
  await forzar(p.id, 'confirmado');
  await cobrar(p.id, 20000);
  falla(await aplicar(envioOp({ pedido_id: p.id, envio_cobrado: 0 })), 'E_TOTAL');
  assert.equal(num((await fila(p.id)).envio_cobrado), 5000);
  const x = ok(await aplicar(envioOp({ pedido_id: p.id, envio_cobrado: 6000 })));
  assert.equal(num(x.total), 21000);
});

await test('idempotencia de editar_envio: el reintento con el mismo op_id devuelve ya_aplicada', async () => {
  const p = await crearPedido([{ articulo_id: CAFE, cantidad: 1 }]);
  const o = envioOp({ pedido_id: p.id, guia: 'I-1' });
  assert.equal((await aplicar(o)).status, 'ok');
  assert.equal((await aplicar(o)).status, 'ya_aplicada');
});

console.log(`\n${passed} pruebas pasaron${process.exitCode ? ' (hay fallas)' : ''}`);
