// T-M1-19 (CAM-112) · RF-COM-03/05/08: las tres ops posteriores de la orden de compra en el cliente (PLAN §4.3).
// `recibir` y `pagar` funcionan sin conexión (D-009); `cancelar` requiere conexión y nunca se encola.
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CaminoDB } from '../db/db'
import { resumirOp } from '../../ui/pendientes/resumen'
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
})
