// T-M1-19 (CAM-112) · RN-COM-01, RF-COM-05/08, [E8]: dos conexiones reales compiten por la misma orden de compra.
// Postgres real (Supabase local). El bloqueo `for update` de las ops orden_compra.recibir/.pagar/.cancelar no se puede
// probar en PGlite (una sola conexión). Ejecutar: npm run test:integration
import assert from 'node:assert/strict';
import { conectar, sesion, hacerMiembro, aplicarOps, rpc, uuid, nuevoRunner } from './entorno.mjs';

const { test } = nuevoRunner();
const admin = await conectar();
const socioA = await sesion('socio-a@integracion.test');
const socioB = await sesion('socio-b@integracion.test');
await hacerMiembro(admin, socioA, 'Socio A');
await hacerMiembro(admin, socioB, 'Socio B');

const sufijo = uuid().slice(0, 8);
const prov = (await admin.query(`insert into terceros (nombre, es_proveedor) values ($1, true) returning id`, [`Proveedor op posterior ${sufijo}`])).rows[0].id;
const prod = (await admin.query(`insert into productos (nombre, categoria) values ($1, 'Café') returning id`, [`Café op posterior ${sufijo}`])).rows[0].id;
const art = (await admin.query(
  `insert into articulos (producto_id, proveedor_id, nombre, presentacion_cantidad, presentacion_unidad)
   values ($1,$2,$3,500,'g') returning id`, [prod, prov, `Café op posterior 500 g ${sufijo}`])).rows[0].id;

const op = (tipo, datos) => ({ op_id: uuid(), tipo, datos });
// Encargo de 20 und a 10.000 = 200.000, sin recepción ni pagos (estado pedida).
const encargo = async () => {
  const r = await aplicarOps(socioA.token, [op('orden_compra.registrar', {
    orden: { proveedor_id: prov, modalidad: 'encargo' }, items: [{ articulo_id: art, cantidad: 20, costo_unitario: 10000 }] })]);
  assert.equal(r.json.resultados[0].status, 'ok', JSON.stringify(r.json));
  const x = r.json.resultados[0].resultado;
  return { orden: x.orden_id, item: x.item_ids[0] };
};
const pagadoDe = async (o) => Number((await admin.query(
  `select coalesce(sum(valor),0) p from pagos where orden_compra_id=$1 and direccion='pago'`, [o])).rows[0].p);
const recibidoDe = async (o) => Number((await admin.query(
  `select coalesce(sum(cantidad_recibida),0) c from ordenes_compra_items where orden_id=$1`, [o])).rows[0].c);
const resultado = (r) => r.json.resultados[0];

console.log('\nT-M1-19 · concurrencia de orden_compra.recibir / .pagar / .cancelar');

await test('[RF-COM-05] dos pagar simultáneos que juntos superan el total: uno ok y un E_PAGO; nunca se paga de más', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const e = await encargo();
    const pago = () => op('orden_compra.pagar', { orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 120000 }] });
    const [a, b] = await Promise.all([aplicarOps(socioA.token, [pago()]), aplicarOps(socioB.token, [pago()])]);
    const rs = [resultado(a), resultado(b)];
    assert.equal(rs.filter((r) => r.status === 'ok').length, 1, `ronda ${ronda}: ${JSON.stringify(rs)}`);
    assert.equal(rs.find((r) => r.status === 'error').error.codigo, 'E_PAGO', `ronda ${ronda}`);
    assert.equal(await pagadoDe(e.orden), 120000, `ronda ${ronda}`);
  }
});

await test('[RN-COM-01][E8] dos recibir simultáneos que juntos superan lo pedido: uno ok y un E_SOBRE_RECEPCION', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const e = await encargo();
    const recibe = () => op('orden_compra.recibir', { orden_id: e.orden, recepcion: { items: [{ orden_item_id: e.item, cantidad: 15 }] } });
    const [a, b] = await Promise.all([aplicarOps(socioA.token, [recibe()]), aplicarOps(socioB.token, [recibe()])]);
    const rs = [resultado(a), resultado(b)];
    assert.equal(rs.filter((r) => r.status === 'ok').length, 1, `ronda ${ronda}: ${JSON.stringify(rs)}`);
    assert.equal(rs.find((r) => r.status === 'error').error.codigo, 'E_SOBRE_RECEPCION', `ronda ${ronda}`);
    assert.equal(await recibidoDe(e.orden), 15, `ronda ${ronda}`);
  }
});

await test('[RN-COM-03] cancelar y recibir simultáneos: o queda cancelada sin recepción, o recibida sin cancelar; nunca las dos', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const e = await encargo();
    const [a, b] = await Promise.all([
      aplicarOps(socioA.token, [op('orden_compra.cancelar', { orden_id: e.orden, motivo: 'integración' })]),
      aplicarOps(socioB.token, [op('orden_compra.recibir', { orden_id: e.orden, recepcion: { items: [{ orden_item_id: e.item, cantidad: 5 }] } })]),
    ]);
    const rs = [resultado(a), resultado(b)];
    assert.equal(rs.filter((r) => r.status === 'ok').length, 1, `ronda ${ronda}: ${JSON.stringify(rs)}`);
    assert.equal(rs.find((r) => r.status === 'error').error.codigo, 'E_ESTADO', `ronda ${ronda}`);
    const estado = (await admin.query(`select estado from ordenes_compra where id=$1`, [e.orden])).rows[0].estado;
    assert.ok(estado === 'cancelada' ? (await recibidoDe(e.orden)) === 0 : estado === 'recibida_parcial', `ronda ${ronda}: ${estado}`);
  }
});

await test('[RF-COM-08] cancelar y pagar simultáneos: sin errores raros ni filas a medias (el bloqueo no cambia el resultado: pagar y luego cancelar es válido)', async () => {
  for (let ronda = 1; ronda <= 5; ronda++) {
    const e = await encargo();
    const [a, b] = await Promise.all([
      aplicarOps(socioA.token, [op('orden_compra.cancelar', { orden_id: e.orden, motivo: 'integración' })]),
      aplicarOps(socioB.token, [op('orden_compra.pagar', { orden_id: e.orden, pagos: [{ medio: 'efectivo', valor: 50000 }] })]),
    ]);
    const estado = (await admin.query(`select estado from ordenes_compra where id=$1`, [e.orden])).rows[0].estado;
    const pagado = await pagadoDe(e.orden);
    assert.ok(['cancelada', 'pedida'].includes(estado), `ronda ${ronda}: ${estado}`);
    if (estado === 'pedida') assert.equal(resultado(a).error.codigo, 'E_ESTADO', 'cancelar solo falla si ya había algo que lo impida');
    assert.ok(pagado === 0 || pagado === 50000, `ronda ${ronda}: pagado ${pagado}`);
    if (resultado(b).status === 'error') assert.equal(pagado, 0, 'un pago rechazado no deja filas');
  }
});

console.log('\nsync_pull');

await test('[RF-SYN-04] sync_pull devuelve la orden con sus recepciones y pagos nuevos, y la cancelada', async () => {
  const desde = new Date(Date.now() - 1000).toISOString();
  const viva = await encargo();
  await aplicarOps(socioA.token, [op('orden_compra.recibir', { orden_id: viva.orden, recepcion: { items: [{ orden_item_id: viva.item, cantidad: 4 }] } })]);
  await aplicarOps(socioA.token, [op('orden_compra.pagar', { orden_id: viva.orden, pagos: [{ medio: 'nequi', valor: 40000 }] })]);
  const muerta = await encargo();
  await aplicarOps(socioA.token, [op('orden_compra.cancelar', { orden_id: muerta.orden, motivo: 'integración' })]);

  const s = await rpc(socioB.token, 'sync_pull', { desde });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const ordenes = s.json.ordenes_compra ?? s.json.tablas?.ordenes_compra ?? [];
  const a = ordenes.find((o) => o.id === viva.orden);
  assert.ok(a, 'la orden con recepción y pago debe venir');
  assert.equal(a.recepciones.length, 1);
  assert.equal(a.recepciones[0].items.length, 1);
  assert.equal(a.pagos.length, 1);
  assert.equal(Number(a.pagos[0].valor), 40000);
  assert.equal(a.pagos.filter((p) => p.direccion && p.direccion !== 'pago').length, 0, 'sin reembolsos');
  assert.equal(ordenes.find((o) => o.id === muerta.orden)?.estado, 'cancelada');
});

await admin.end();
