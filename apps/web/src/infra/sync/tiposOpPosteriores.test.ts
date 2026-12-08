// T-M1-19 (CAM-112) · RF-COM-03/05/08: las tres ops posteriores de la orden de compra en el cliente (PLAN §4.3).
// `recibir` y `pagar` funcionan sin conexión (D-009); `cancelar` requiere conexión y nunca se encola.
// T-M1-20 (CAM-115) · D-025: las tres ops posteriores del pedido de venta (`cambiar_estado`, `editar_items`, `editar_envio`)
// tampoco se encolan nunca.
// T-M1-21 (CAM-116) · RF-PAG-01, D-027: `pago.cobrar` tampoco se encola nunca.
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CaminoDB } from '../db/db'
import { resumirOp } from '../../ui/pendientes/resumen'
import { formatCOP } from '../../lib/formato'
import { TIPOS_OP } from './tiposOp'

const ok = (tipo: string, datos: unknown) => TIPOS_OP[tipo]!.schema.safeParse(datos).success
const ORDEN = '11111111-1111-1111-1111-111111111111'
const ITEM = '22222222-2222-2222-2222-222222222222'

describe('tipos de op posteriores de la orden de compra', () => {
  it('[RF-COM-03] orden_compra.recibir está registrado y admite offline', () => {
    expect(TIPOS_OP['orden_compra.recibir']?.admiteOffline).toBe(true)
  })
  it('[RF-COM-05] orden_compra.pagar está registrado y admite offline', () => {
    expect(TIPOS_OP['orden_compra.pagar']?.admiteOffline).toBe(true)
  })
  it('[RF-COM-08] orden_compra.cancelar está registrado y NO admite offline', () => {
    expect(TIPOS_OP['orden_compra.cancelar']).toBeDefined()
    expect(TIPOS_OP['orden_compra.cancelar']?.admiteOffline).toBe(false)
  })

  it('recibir: exige orden_id y al menos una fila en recepcion.items', () => {
    expect(ok('orden_compra.recibir', { orden_id: ORDEN, recepcion: { items: [{ orden_item_id: ITEM, cantidad: 5 }] } })).toBe(true)
    expect(ok('orden_compra.recibir', { recepcion: { items: [{ orden_item_id: ITEM, cantidad: 5 }] } })).toBe(false)
    expect(ok('orden_compra.recibir', { orden_id: ORDEN, recepcion: { items: [] } })).toBe(false)
    expect(ok('orden_compra.recibir', { orden_id: ORDEN })).toBe(false)
  })
  it('recibir: la cantidad de cada fila es positiva', () => {
    expect(ok('orden_compra.recibir', { orden_id: ORDEN, recepcion: { items: [{ orden_item_id: ITEM, cantidad: 0 }] } })).toBe(false)
    expect(ok('orden_compra.recibir', { orden_id: ORDEN, recepcion: { items: [{ orden_item_id: ITEM, cantidad: -1 }] } })).toBe(false)
  })

  it('pagar: exige orden_id y al menos un pago con valor positivo', () => {
    expect(ok('orden_compra.pagar', { orden_id: ORDEN, pagos: [{ medio: 'efectivo', valor: 1000 }] })).toBe(true)
    expect(ok('orden_compra.pagar', { pagos: [{ medio: 'efectivo', valor: 1000 }] })).toBe(false)
    expect(ok('orden_compra.pagar', { orden_id: ORDEN, pagos: [] })).toBe(false)
    expect(ok('orden_compra.pagar', { orden_id: ORDEN, pagos: [{ medio: 'efectivo', valor: 0 }] })).toBe(false)
  })

  it('cancelar: exige orden_id y un motivo con texto', () => {
    expect(ok('orden_compra.cancelar', { orden_id: ORDEN, motivo: 'No entregó' })).toBe(true)
    expect(ok('orden_compra.cancelar', { orden_id: ORDEN, motivo: '' })).toBe(false)
    expect(ok('orden_compra.cancelar', { orden_id: ORDEN })).toBe(false)
    expect(ok('orden_compra.cancelar', { motivo: 'No entregó' })).toBe(false)
  })
})

describe('tipos de op posteriores del pedido de venta (T-M1-20)', () => {
  const PEDIDO = '33333333-3333-3333-3333-333333333333'
  const ART = '44444444-4444-4444-4444-444444444444'
  it('[RF-VEN-05][D-009] las tres están registradas y NO admiten offline', () => {
    for (const t of ['pedido_venta.cambiar_estado', 'pedido_venta.editar_items', 'pedido_venta.editar_envio']) {
      expect(TIPOS_OP[t], t).toBeDefined()
      expect(TIPOS_OP[t]?.admiteOffline, t).toBe(false)
    }
  })
  it('cambiar_estado: exige pedido_id y un estado de destino válido (no recibido)', () => {
    expect(ok('pedido_venta.cambiar_estado', { pedido_id: PEDIDO, estado: 'confirmado' })).toBe(true)
    expect(ok('pedido_venta.cambiar_estado', { pedido_id: PEDIDO, estado: 'cancelado', motivo: 'x' })).toBe(true)
    expect(ok('pedido_venta.cambiar_estado', { pedido_id: PEDIDO, estado: 'recibido' })).toBe(false)
    expect(ok('pedido_venta.cambiar_estado', { pedido_id: PEDIDO })).toBe(false)
    expect(ok('pedido_venta.cambiar_estado', { estado: 'confirmado' })).toBe(false)
  })
  it('editar_items: exige pedido_id y al menos un ítem con artículo y cantidad positiva', () => {
    expect(ok('pedido_venta.editar_items', { pedido_id: PEDIDO, items: [{ articulo_id: ART, cantidad: 1 }] })).toBe(true)
    expect(ok('pedido_venta.editar_items', { pedido_id: PEDIDO, items: [] })).toBe(false)
    expect(ok('pedido_venta.editar_items', { pedido_id: PEDIDO, items: [{ articulo_id: ART, cantidad: 0 }] })).toBe(false)
    expect(ok('pedido_venta.editar_items', { items: [{ articulo_id: ART, cantidad: 1 }] })).toBe(false)
  })
  it('editar_envio: exige pedido_id; los costos no pueden ser negativos', () => {
    expect(ok('pedido_venta.editar_envio', { pedido_id: PEDIDO, guia: 'G1', envio_costo: 8000 })).toBe(true)
    expect(ok('pedido_venta.editar_envio', { pedido_id: PEDIDO, transportadora: null })).toBe(true)
    expect(ok('pedido_venta.editar_envio', { pedido_id: PEDIDO, envio_costo: -1 })).toBe(false)
    expect(ok('pedido_venta.editar_envio', { guia: 'G1' })).toBe(false)
  })
})

describe('resumirOp de las ops posteriores', () => {
  let db: CaminoDB
  beforeEach(async () => {
    db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
    await db.open()
  })
  afterEach(() => db.close())
  const op = (tipo: string, datos: unknown) => ({ op_id: 'op-1', tipo, datos, estado: 'pendiente' as const, created_at: '2026-11-20T10:00:00Z' })

  it('cada op tiene su texto en Pendientes, no el nombre técnico', async () => {
    expect(await resumirOp(db, op('orden_compra.recibir', { orden_id: ORDEN }))).toBe('Recibir compra')
    expect(await resumirOp(db, op('orden_compra.pagar', { orden_id: ORDEN }))).toBe('Pagar compra')
    expect(await resumirOp(db, op('orden_compra.cancelar', { orden_id: ORDEN }))).toBe('Cancelar compra')
  })

  it('[T-M1-20] las ops del pedido de venta dicen qué hacen', async () => {
    const P = '33333333-3333-3333-3333-333333333333'
    expect(await resumirOp(db, op('pedido_venta.cambiar_estado', { pedido_id: P, estado: 'confirmado' }))).toBe('Confirmar pedido')
    expect(await resumirOp(db, op('pedido_venta.cambiar_estado', { pedido_id: P, estado: 'finalizado' }))).toBe('Finalizar pedido')
    expect(await resumirOp(db, op('pedido_venta.cambiar_estado', { pedido_id: P, estado: 'cancelado' }))).toBe('Cancelar pedido')
    expect(await resumirOp(db, op('pedido_venta.cambiar_estado', { pedido_id: P, estado: 'devuelto' }))).toBe('Registrar devolución del pedido')
    expect(await resumirOp(db, op('pedido_venta.editar_items', { pedido_id: P }))).toBe('Editar ítems del pedido')
    expect(await resumirOp(db, op('pedido_venta.editar_envio', { pedido_id: P }))).toBe('Editar envío del pedido')
  })

  it('[T-M1-21] el cobro dice su valor en COP', async () => {
    const P = '33333333-3333-3333-3333-333333333333'
    expect(await resumirOp(db, op('pago.cobrar', { pedido_id: P, valor: 40000, medio: 'nequi' }))).toBe(`Cobro · ${formatCOP(40000)}`)
  })
})

describe('pago.cobrar en el cliente (T-M1-21)', () => {
  const P = '55555555-5555-5555-5555-555555555555'
  it('[RF-PAG-01][D-009] está registrado y NO admite offline', () => {
    expect(TIPOS_OP['pago.cobrar']).toBeDefined()
    expect(TIPOS_OP['pago.cobrar']?.admiteOffline).toBe(false)
  })
  it('[RF-PAG-01] exige pedido_id, valor entero positivo y un medio válido', () => {
    expect(ok('pago.cobrar', { pedido_id: P, valor: 40000, medio: 'nequi' })).toBe(true)
    expect(ok('pago.cobrar', { pedido_id: P, valor: 40000, medio: 'efectivo', id: P, fecha: '2026-12-08', referencia: 'x', pagado_por: P })).toBe(true)
    expect(ok('pago.cobrar', { valor: 40000, medio: 'nequi' })).toBe(false)
    expect(ok('pago.cobrar', { pedido_id: P, valor: 0, medio: 'nequi' })).toBe(false)
    expect(ok('pago.cobrar', { pedido_id: P, valor: -1, medio: 'nequi' })).toBe(false)
    expect(ok('pago.cobrar', { pedido_id: P, valor: 10.5, medio: 'nequi' })).toBe(false)
    expect(ok('pago.cobrar', { pedido_id: P, valor: 40000 })).toBe(false)
    expect(ok('pago.cobrar', { pedido_id: P, valor: 40000, medio: 'bitcoin' })).toBe(false)
  })
})
