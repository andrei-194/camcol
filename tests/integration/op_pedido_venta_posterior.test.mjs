// T-M1-20 (CAM-115) · RN-VEN-01/02, RF-VEN-05, RN-PAG-01: dos conexiones reales compiten por el mismo pedido de venta.
// Postgres real (Supabase local). El bloqueo `for update` de las ops pedido_venta.* no se puede probar en PGlite
// (una sola conexión). Ejecutar: npm run test:integration
import assert from 'node:assert/strict';
import { conectar, sesion, hacerMiembro, aplicarOps, uuid, nuevoRunner } from './entorno.mjs';

const { test } = nuevoRunner();
const admin = await conectar();
const socioA = await sesion('socio-a@integracion.test');
const socioB = await sesion('socio-b@integracion.test');
await hacerMiembro(admin, socioA, 'Socio A');
await hacerMiembro(admin, socioB, 'Socio B');

const sufijo = uuid().slice(0, 8);
const cli = (await admin.query(`insert into terceros (nombre, es_cliente) values ($1, true) returning id`, [`Cliente op posterior ${sufijo}`])).rows[0].id;
const prod = (await admin.query(`insert into productos (nombre, categoria) values ($1, 'Café') returning id`, [`Café pv posterior ${sufijo}`])).rows[0].id;
const art = (await admin.query(
  `insert into articulos (producto_id, nombre, presentacion_cantidad, presentacion_unidad)
   values ($1,$2,500,'g') returning id`, [prod, `Café pv posterior 500 g ${sufijo}`])).rows[0].id;
const publica = (await admin.query(`select id from listas_precio where es_publica`)).rows[0].id;
await admin.query(`insert into precios (lista_id, articulo_id, precio, cantidad_minima) values ($1,$2,15000,1)`, [publica, art]);

const op = (tipo, datos) => ({ op_id: uuid(), tipo, datos });
const resultado = (r) => r.json.resultados[0];
const pedido = async () => {
  const r = await aplicarOps(socioA.token, [op('pedido_venta.crear', { pedido: { cliente_id: cli }, items: [{ articulo_id: art, cantidad: 2 }] })]);
  assert.equal(resultado(r).status, 'ok', JSON.stringify(r.json));
  return { id: resultado(r).resultado.pedido_id, item: resultado(r).resultado.item_ids[0] };
};
const estadoDe = async (id) => (await admin.query(`select estado from pedidos_venta where id=$1`, [id])).rows[0].estado;
const eventosDe = async (id) => Number((await admin.query(`select count(*) n from eventos_estado where entidad='pedido_venta' and entidad_id=$1`, [id])).rows[0].n);

console.log('\nT-M1-20 · concurrencia de pedido_venta.cambiar_estado / .editar_items');

await test('[RN-VEN-01] dos confirmar simultáneos del mismo pedido: uno ok y un E_ESTADO; un solo evento', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const p = await pedido();
    const confirma = () => op('pedido_venta.cambiar_estado', { pedido_id: p.id, estado: 'confirmado' });
    const [a, b] = await Promise.all([aplicarOps(socioA.token, [confirma()]), aplicarOps(socioB.token, [confirma()])]);
    const rs = [resultado(a), resultado(b)];
    assert.equal(rs.filter((r) => r.status === 'ok').length, 1, `ronda ${ronda}: ${JSON.stringify(rs)}`);
    assert.equal(rs.find((r) => r.status === 'error').error.codigo, 'E_ESTADO', `ronda ${ronda}`);
    assert.equal(await estadoDe(p.id), 'confirmado');
    assert.equal(await eventosDe(p.id), 1, `ronda ${ronda}`);
  }
});

await test('[RN-VEN-02] cancelar y confirmar simultáneos: gana uno y el otro recibe E_ESTADO; el estado final es coherente', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const p = await pedido();
    const [a, b] = await Promise.all([
      aplicarOps(socioA.token, [op('pedido_venta.cambiar_estado', { pedido_id: p.id, estado: 'cancelado', motivo: 'integración' })]),
      aplicarOps(socioB.token, [op('pedido_venta.cambiar_estado', { pedido_id: p.id, estado: 'confirmado' })]),
    ]);
    const rs = [resultado(a), resultado(b)];
    const estado = await estadoDe(p.id);
    // Confirmar y luego cancelar es válido; cancelar primero deja a confirmar con E_ESTADO. En ambos casos queda cancelado.
    assert.equal(estado, 'cancelado', `ronda ${ronda}: ${estado} ${JSON.stringify(rs)}`);
    const errores = rs.filter((r) => r.status === 'error');
    assert.ok(errores.every((r) => r.error.codigo === 'E_ESTADO'), `ronda ${ronda}: ${JSON.stringify(rs)}`);
  }
});

await test('[RF-VEN-10] editar_items y cancelar simultáneos: nunca quedan ítems editados en un pedido cancelado a medias', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const p = await pedido();
    const [a, b] = await Promise.all([
      aplicarOps(socioA.token, [op('pedido_venta.editar_items', { pedido_id: p.id, items: [{ id: p.item, articulo_id: art, cantidad: 5 }] })]),
      aplicarOps(socioB.token, [op('pedido_venta.cambiar_estado', { pedido_id: p.id, estado: 'cancelado', motivo: 'integración' })]),
    ]);
    assert.equal(await estadoDe(p.id), 'cancelado');
    const cant = Number((await admin.query(`select cantidad from pedidos_venta_items where id=$1`, [p.item])).rows[0].cantidad);
    if (resultado(a).status === 'ok') assert.equal(cant, 5);
    else { assert.equal(resultado(a).error.codigo, 'E_ESTADO'); assert.equal(cant, 2); }
    assert.equal(resultado(b).status, 'ok', JSON.stringify(resultado(b)));
  }
});

await admin.end();
