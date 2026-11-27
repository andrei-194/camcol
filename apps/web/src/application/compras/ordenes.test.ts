// Detalle de la orden de compra (T-M5-02, CAM-62): vista con lo pendiente de subir, qué acciones se ofrecen, validación y
// armado de `orden_compra.recibir`, `.pagar` y `.cancelar`, y la fila local tras aplicarlas. RF-COM-03/05/08,
// RN-COM-01/02/03, [E8]. Datos ficticios.
import { describe, expect, it } from 'vitest'
import type { Fila, OpOutbox } from '../../infra/db/db'
import {
  acciones,
  armarCancelacion,
  armarPago,
  armarRecepcion,
  construirVista,
  ordenTrasCancelar,
  ordenTrasPagar,
  ordenTrasRecibir,
  ordenesOrdenadas,
  validarMotivo,
  validarPago,
  validarRecepcion,
  type FormPago,
  type FormRecepcion,
} from './ordenes'

const HOY = '2026-11-20'
let n = 0
const id = () => `id-${++n}`

/** Encargo de 20 und de café (a1) y 10 de crema (a2, con vencimiento) a $30.000 y $10.000: total $700.000. */
const encargo = (extra: Record<string, unknown> = {}): Fila => ({
  id: 'oc1',
  proveedor_id: 'p1',
  modalidad: 'encargo',
  estado: 'pedida',
  fecha: '2026-11-18T15:00:00Z',
  total: 700000,
  items: [
    { id: 'i1', orden_id: 'oc1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 0 },
    { id: 'i2', orden_id: 'oc1', articulo_id: 'a2', cantidad: 10, costo_unitario: 10000, cantidad_recibida: 0 },
  ],
  recepciones: [],
  pagos: [],
  ...extra,
})

const op = (tipo: string, datos: unknown, extra: Partial<OpOutbox> = {}): OpOutbox => ({
  op_id: id(),
  tipo,
  datos,
  estado: 'pendiente',
  created_at: '2026-11-20T10:00:00Z',
  ...extra,
})

describe('[RF-COM-03][E8] construirVista', () => {
  it('sin operaciones pendientes: lo pedido, lo recibido y lo que falta por ítem; saldo = total − pagado', () => {
    const v = construirVista(encargo({ pagos: [{ id: 'g1', valor: 200000, direccion: 'pago' }] }), [])
    expect(v.items.map((i) => [i.pedido, i.recibido, i.pendiente])).toEqual([[20, 0, 20], [10, 0, 10]])
    expect(v.pagado).toBe(200000)
    expect(v.saldo).toBe(500000)
    expect(v.opsSinSubir).toBe(0)
  })

  it('[E8] recibida a medias: 20 und, 8 recibidas → quedan 12 por recibir', () => {
    const v = construirVista(encargo({ estado: 'recibida_parcial', items: [{ id: 'i1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 8 }] }), [])
    expect(v.items[0]).toMatchObject({ recibido: 8, pendiente: 12 })
    expect(v.estado).toBe('recibida_parcial')
  })

  it('lo recibido o pagado en operaciones sin subir cuenta como ya hecho, para no repetirlo', () => {
    const ops = [
      op('orden_compra.recibir', { orden_id: 'oc1', recepcion: { id: 'r1', items: [{ orden_item_id: 'i1', cantidad: 8 }] } }),
      op('orden_compra.pagar', { orden_id: 'oc1', pagos: [{ id: 'g9', medio: 'efectivo', valor: 100000 }] }),
      op('orden_compra.pagar', { orden_id: 'otra', pagos: [{ id: 'g8', medio: 'efectivo', valor: 5 }] }),
      op('gasto.registrar', { orden_id: 'oc1' }),
    ]
    const v = construirVista(encargo(), ops)
    expect(v.items[0]).toMatchObject({ recibido: 0, enOutbox: 8, pendiente: 12 })
    expect(v.pagado).toBe(0)
    expect(v.pagadoEnOutbox).toBe(100000)
    expect(v.saldo).toBe(600000)
    expect(v.opsSinSubir).toBe(2)
  })

  it('con decimales no hay error de coma flotante: 0,1 + 0,2 recibidos', () => {
    const o = encargo({ items: [{ id: 'i1', articulo_id: 'a1', cantidad: 1, costo_unitario: 10, cantidad_recibida: 0.1 }] })
    const v = construirVista(o, [op('orden_compra.recibir', { orden_id: 'oc1', recepcion: { id: 'r', items: [{ orden_item_id: 'i1', cantidad: 0.2 }] } })])
    expect(v.items[0]!.pendiente).toBe(0.7)
  })

  it('una orden sin ítems o pagos embebidos (fila incompleta) no rompe', () => {
    const v = construirVista({ id: 'x', estado: 'pedida', total: 0 }, [])
    expect(v.items).toEqual([])
    expect(v.saldo).toBe(0)
  })
})

describe('[RF-COM-03][RF-COM-05][RF-COM-08][RN-COM-03] acciones', () => {
  it('encargo pedido sin nada: recibir, pagar y cancelar', () => {
    expect(acciones(construirVista(encargo(), []))).toEqual({ recibir: true, pagar: true, cancelar: true })
  })

  it('[RN-COM-03] con recepciones (o recibida a medias) no se cancela, pero se sigue recibiendo y pagando', () => {
    const o = encargo({ estado: 'recibida_parcial', recepciones: [{ id: 'r1', items: [] }] })
    expect(acciones(construirVista(o, []))).toEqual({ recibir: true, pagar: true, cancelar: false })
  })

  it('recibida del todo y pagada del todo: no queda nada que hacer', () => {
    const o = encargo({
      estado: 'recibida',
      recepciones: [{ id: 'r1', items: [] }],
      items: [{ id: 'i1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 20 }],
      total: 600000,
      pagos: [{ id: 'g1', valor: 600000, direccion: 'pago' }],
    })
    expect(acciones(construirVista(o, []))).toEqual({ recibir: false, pagar: false, cancelar: false })
  })

  it('[RF-COM-08] cancelada: nada. El pago ya hecho no se toca', () => {
    expect(acciones(construirVista(encargo({ estado: 'cancelada' }), []))).toEqual({ recibir: false, pagar: false, cancelar: false })
  })

  it('[RN-COM-04] compra de apertura: ni recibir ni pagar ni cancelar', () => {
    expect(acciones(construirVista(encargo({ modalidad: 'apertura', estado: 'recibida' }), []))).toEqual({ recibir: false, pagar: false, cancelar: false })
  })

  it('[RF-COM-08] con operaciones sin subir en este teléfono no se ofrece cancelar (la carrera de D-018), pero sí lo demás', () => {
    const ops = [op('orden_compra.pagar', { orden_id: 'oc1', pagos: [{ id: 'g', medio: 'nequi', valor: 1000 }] })]
    expect(acciones(construirVista(encargo(), ops))).toEqual({ recibir: true, pagar: true, cancelar: false })
  })

  it('lo recibido y pagado sin subir también agota las acciones', () => {
    const ops = [
      op('orden_compra.recibir', { orden_id: 'oc1', recepcion: { id: 'r', items: [{ orden_item_id: 'i1', cantidad: 20 }, { orden_item_id: 'i2', cantidad: 10 }] } }),
      op('orden_compra.pagar', { orden_id: 'oc1', pagos: [{ id: 'g', medio: 'nequi', valor: 700000 }] }),
    ]
    expect(acciones(construirVista(encargo(), ops))).toEqual({ recibir: false, pagar: false, cancelar: false })
  })
})

describe('[RF-COM-03][RN-COM-01][RN-COM-02][E8] recepción', () => {
  const info = { a1: { controla_vencimiento: false }, a2: { controla_vencimiento: true } }
  const form = (lineas: FormRecepcion['lineas'], fecha = HOY): FormRecepcion => ({ fecha, lineas })
  const vista = () => construirVista(encargo(), [])

  it('[E8] recibir 8 de 20 es válido; 13 de 12 pendientes falla por sobre-recepción', () => {
    const v = construirVista(encargo({ items: [{ id: 'i1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 8 }] }), [])
    expect(validarRecepcion(form({ i1: { cantidad: '12', lote: '', vencimiento: '' } }), v, info, HOY)).toEqual({})
    const e = validarRecepcion(form({ i1: { cantidad: '13', lote: '', vencimiento: '' } }), v, info, HOY)
    expect(e.lineas?.['i1']?.cantidad).toMatch(/solo faltan 12/i)
  })

  it('lo recibido en una op sin subir también cuenta para el límite', () => {
    const v = construirVista(encargo(), [op('orden_compra.recibir', { orden_id: 'oc1', recepcion: { id: 'r', items: [{ orden_item_id: 'i1', cantidad: 15 }] } })])
    const e = validarRecepcion(form({ i1: { cantidad: '6', lote: '', vencimiento: '' } }), v, info, HOY)
    expect(e.lineas?.['i1']?.cantidad).toMatch(/solo faltan 5/i)
  })

  it('hay que recibir algo: todas las cantidades vacías → error general; las líneas vacías se omiten', () => {
    expect(validarRecepcion(form({ i1: { cantidad: '', lote: '', vencimiento: '' }, i2: { cantidad: ' ', lote: '', vencimiento: '' } }), vista(), info, HOY).general).toMatch(/cantidad/i)
    expect(validarRecepcion(form({ i1: { cantidad: '5', lote: '', vencimiento: '' }, i2: { cantidad: '', lote: '', vencimiento: '' } }), vista(), info, HOY)).toEqual({})
  })

  it('cantidad inválida: texto, cero, negativa, más de 3 decimales', () => {
    for (const c of ['abc', '0', '-2', '1,2345']) {
      expect(validarRecepcion(form({ i1: { cantidad: c, lote: '', vencimiento: '' } }), vista(), info, HOY).lineas?.['i1']?.cantidad, c).toBeTruthy()
    }
  })

  it('[RN-COM-02] el artículo que controla vencimiento lo exige al recibir', () => {
    const e = validarRecepcion(form({ i2: { cantidad: '3', lote: '', vencimiento: '' } }), vista(), info, HOY)
    expect(e.lineas?.['i2']?.vencimiento).toMatch(/vencimiento/i)
    expect(validarRecepcion(form({ i2: { cantidad: '3', lote: '', vencimiento: '2027-01-31' } }), vista(), info, HOY)).toEqual({})
  })

  it('la fecha es obligatoria y no puede ser futura', () => {
    expect(validarRecepcion(form({ i1: { cantidad: '1', lote: '', vencimiento: '' } }, ''), vista(), info, HOY).fecha).toBeTruthy()
    expect(validarRecepcion(form({ i1: { cantidad: '1', lote: '', vencimiento: '' } }, '2026-11-22'), vista(), info, HOY).fecha).toMatch(/futura/i)
  })

  it('armarRecepcion: orden_id, fecha del día y solo las líneas con cantidad; lote y vencimiento solo si hay', () => {
    const d = armarRecepcion(
      form({ i1: { cantidad: '8', lote: '', vencimiento: '' }, i2: { cantidad: '2,5', lote: ' L-7 ', vencimiento: '2027-01-31' } }),
      vista(),
      id,
    )
    expect(d.orden_id).toBe('oc1')
    expect(d.recepcion.fecha).toBe(HOY)
    expect(d.recepcion.items).toEqual([
      { id: expect.any(String), orden_item_id: 'i1', cantidad: 8 },
      { id: expect.any(String), orden_item_id: 'i2', cantidad: 2.5, lote_codigo: 'L-7', fecha_vencimiento: '2027-01-31' },
    ])
    expect(d.recepcion.id).toEqual(expect.any(String))
  })
})

describe('[RF-COM-05] pago', () => {
  const form = (valor: string, medio = 'efectivo', fecha = HOY): FormPago => ({ valor, medio, fecha })
  const vista = () => construirVista(encargo({ pagos: [{ id: 'g1', valor: 200000, direccion: 'pago' }] }), []) // saldo 500.000

  it('un pago parcial o el saldo exacto es válido; pasarse del saldo no', () => {
    expect(validarPago(form('100.000'), vista(), HOY)).toEqual({})
    expect(validarPago(form('500.000'), vista(), HOY)).toEqual({})
    expect(validarPago(form('500.001'), vista(), HOY).valor).toMatch(/saldo/i)
  })

  it('el saldo descuenta también lo pagado en operaciones sin subir', () => {
    const v = construirVista(encargo(), [op('orden_compra.pagar', { orden_id: 'oc1', pagos: [{ id: 'g', medio: 'nequi', valor: 650000 }] })])
    expect(validarPago(form('50.001'), v, HOY).valor).toMatch(/saldo/i)
    expect(validarPago(form('50.000'), v, HOY)).toEqual({})
  })

  it('valor: vacío, texto, cero, decimales', () => {
    for (const x of ['', 'abc', '0', '1,5', '-3']) expect(validarPago(form(x), vista(), HOY).valor, x).toBeTruthy()
  })

  it('el medio debe ser uno de los cuatro y la fecha no puede ser futura ni faltar', () => {
    expect(validarPago(form('1.000', 'cheque'), vista(), HOY).medio).toBeTruthy()
    expect(validarPago(form('1.000', 'nequi', '2026-11-21'), vista(), HOY).fecha).toMatch(/futura/i)
    expect(validarPago(form('1.000', 'nequi', ''), vista(), HOY).fecha).toBeTruthy()
  })

  it('armarPago: un pago con id, medio, valor entero y fecha del día', () => {
    expect(armarPago(form('150.000', 'nequi'), vista(), id)).toEqual({
      orden_id: 'oc1',
      pagos: [{ id: expect.any(String), medio: 'nequi', valor: 150000, fecha: HOY }],
    })
  })
})

describe('[RF-COM-08] cancelar', () => {
  it('el motivo es obligatorio: vacío o solo espacios falla', () => {
    expect(validarMotivo('')).toMatch(/motivo/i)
    expect(validarMotivo('   ')).toMatch(/motivo/i)
    expect(validarMotivo('El campesino no entregó')).toBeUndefined()
  })

  it('armarCancelacion recorta el motivo', () => {
    expect(armarCancelacion(construirVista(encargo(), []), '  no llegó ')).toEqual({ orden_id: 'oc1', motivo: 'no llegó' })
  })
})

describe('fila local tras aplicar la op en línea (la cola de sync_pull la pisa luego con lo del servidor)', () => {
  it('recibir: suma la recepción, actualiza lo recibido y el estado que devolvió el servidor', () => {
    const datos = armarRecepcion({ fecha: HOY, lineas: { i1: { cantidad: '8', lote: '', vencimiento: '' } } }, construirVista(encargo(), []), id)
    const nueva = ordenTrasRecibir(encargo(), datos, { recepcion_id: 'srv', estado: 'recibida_parcial', recibido: [{ orden_item_id: 'i1', cantidad_recibida: 8 }, { orden_item_id: 'i2', cantidad_recibida: 0 }] })
    expect(nueva['estado']).toBe('recibida_parcial')
    expect((nueva['items'] as Fila[]).map((i) => i['cantidad_recibida'])).toEqual([8, 0])
    expect(nueva['recepciones']).toHaveLength(1)
  })

  it('recibir sin el resultado del servidor (forma inesperada) no pierde la recepción', () => {
    const datos = armarRecepcion({ fecha: HOY, lineas: { i1: { cantidad: '8', lote: '', vencimiento: '' } } }, construirVista(encargo(), []), id)
    const nueva = ordenTrasRecibir(encargo(), datos, undefined)
    expect(nueva['recepciones']).toHaveLength(1)
  })

  it('pagar: agrega el pago con dirección «pago»', () => {
    const datos = armarPago({ valor: '100.000', medio: 'efectivo', fecha: HOY }, construirVista(encargo(), []), id)
    const nueva = ordenTrasPagar(encargo(), datos)
    expect(nueva['pagos']).toEqual([expect.objectContaining({ valor: 100000, direccion: 'pago', orden_compra_id: 'oc1' })])
  })

  it('cancelar: deja el estado «cancelada» y conserva los pagos', () => {
    const o = encargo({ pagos: [{ id: 'g1', valor: 80000, direccion: 'pago' }] })
    const nueva = ordenTrasCancelar(o)
    expect(nueva['estado']).toBe('cancelada')
    expect(nueva['pagos']).toHaveLength(1)
  })
})

describe('[RF-COM-03][RF-COM-05][RF-COM-08] la orden misma aún no se sube (EGM CAM-62 [1])', () => {
  it('una orden `_pendiente` (registrada sin señal) no ofrece recibir, pagar ni cancelar: el servidor aún no la conoce', () => {
    const v = construirVista(encargo({ _pendiente: 'op-registrar' }), [])
    expect(v.ordenSinSubir).toBe(true)
    expect(acciones(v)).toEqual({ recibir: false, pagar: false, cancelar: false })
  })

  it('lo mismo si solo está la op `orden_compra.registrar` de esa orden en la outbox', () => {
    const registrar = op('orden_compra.registrar', { orden: { id: 'oc1' }, items: [] })
    expect(construirVista(encargo(), [registrar]).ordenSinSubir).toBe(true)
    expect(construirVista(encargo(), [op('orden_compra.registrar', { orden: { id: 'otra' }, items: [] })]).ordenSinSubir).toBe(false)
    expect(acciones(construirVista(encargo(), [registrar]))).toEqual({ recibir: false, pagar: false, cancelar: false })
  })

  it('una orden que ya está en el servidor no se marca', () => {
    expect(construirVista(encargo(), []).ordenSinSubir).toBe(false)
  })
})

describe('[RN-COM-01] líneas sin nada pendiente (EGM CAM-62 [3])', () => {
  const info = { a1: { controla_vencimiento: false }, a2: { controla_vencimiento: true } }
  const agotado = () =>
    construirVista(encargo({ items: [
      { id: 'i1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 20 },
      { id: 'i2', articulo_id: 'a2', cantidad: 10, costo_unitario: 10000, cantidad_recibida: 0 },
    ] }), [])

  it('una cantidad escrita en un ítem que ya se agotó se ignora, no da un error que nadie ve', () => {
    const f: FormRecepcion = { fecha: HOY, lineas: { i1: { cantidad: '3', lote: '', vencimiento: '' }, i2: { cantidad: '2', lote: '', vencimiento: '2027-01-31' } } }
    expect(validarRecepcion(f, agotado(), info, HOY)).toEqual({})
    expect(armarRecepcion(f, agotado(), id).recepcion.items.map((i) => i.orden_item_id)).toEqual(['i2'])
  })

  it('si solo queda la línea agotada, pide escribir una cantidad', () => {
    const f: FormRecepcion = { fecha: HOY, lineas: { i1: { cantidad: '3', lote: '', vencimiento: '' } } }
    expect(validarRecepcion(f, agotado(), info, HOY).general).toMatch(/cantidad/i)
  })
})

describe('lista', () => {
  it('ordenesOrdenadas: la más reciente primero y sin las borradas', () => {
    const a = encargo({ id: 'a', fecha: '2026-11-10T00:00:00Z' })
    const b = encargo({ id: 'b', fecha: '2026-11-19T00:00:00Z' })
    const c = encargo({ id: 'c', fecha: '2026-11-15T00:00:00Z', deleted_at: '2026-11-16T00:00:00Z' })
    expect(ordenesOrdenadas([a, b, c]).map((o) => o.id)).toEqual(['b', 'a'])
  })
})
