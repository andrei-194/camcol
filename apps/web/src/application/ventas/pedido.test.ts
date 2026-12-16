// Lógica de «Nuevo pedido» (T-M4-02, CAM-56, D-022). RF-VEN-01/02/03/08, RN-PRE-01, RNF-UX-05. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { calcularTotales } from '../../domain/totals'
import type { CatalogoPrecios } from '../../domain/pricing/pricing'
import {
  agregarArticulo,
  armarDatosPedido,
  conResolucion,
  filaLocalPedido,
  terceroNuevoLocal,
  formVacio,
  precioLinea,
  textoAdvertencias,
  totalesPedido,
  validarPedido,
  type ContextoPedido,
  type FormPedido,
} from './pedido'

const catalogo: CatalogoPrecios = {
  listaPublicaId: 'pub',
  precios: [
    { listaId: 'pub', articuloId: 'a1', precio: 20000, cantidadMinima: 1 },
    { listaId: 'pub', articuloId: 'a1', precio: 19000, cantidadMinima: 2 }, // «Llévate 2»
    { listaId: 'may', articuloId: 'a1', precio: 18000, cantidadMinima: 1 },
    { listaId: 'pub', articuloId: 'a2', precio: 15000, cantidadMinima: 1 },
  ],
}
const ctx: ContextoPedido = { catalogo, listaClienteId: null, tasas: { a1: 0, a2: 19 } }
const AHORA = new Date('2026-12-02T15:00:00Z')
const HOY = '2026-12-02'

const base = (): FormPedido => ({
  ...formVacio(),
  clienteId: 'c1',
  lineas: [{ articuloId: 'a1', cantidad: '1', descuentoPct: '' }],
})

describe('[RNF-UX-05] agregar artículos con un toque', () => {
  it('el primer toque crea la línea con cantidad 1 y el siguiente suma 1', () => {
    let f = agregarArticulo(formVacio(), 'a1')
    expect(f.lineas).toEqual([{ articuloId: 'a1', cantidad: '1', descuentoPct: '' }])
    f = agregarArticulo(f, 'a1')
    expect(f.lineas).toEqual([{ articuloId: 'a1', cantidad: '2', descuentoPct: '' }])
    f = agregarArticulo(f, 'a2')
    expect(f.lineas.map((l) => l.articuloId)).toEqual(['a1', 'a2'])
  })
})

describe('[RF-VEN-02][RN-PRE-01] precio de lista de una línea (vista previa)', () => {
  it('lista pública con escalón por cantidad', () => {
    expect(precioLinea(ctx, { articuloId: 'a1', cantidad: '1', descuentoPct: '' })).toBe(20000)
    expect(precioLinea(ctx, { articuloId: 'a1', cantidad: '2', descuentoPct: '' })).toBe(19000)
  })
  it('lista del cliente, con respaldo en la pública', () => {
    const conLista = { ...ctx, listaClienteId: 'may' }
    expect(precioLinea(conLista, { articuloId: 'a1', cantidad: '1', descuentoPct: '' })).toBe(18000)
    expect(precioLinea(conLista, { articuloId: 'a2', cantidad: '1', descuentoPct: '' })).toBe(15000) // no está en «may»
  })
  it('sin precio o con cantidad inválida es null (no se inventa un precio)', () => {
    expect(precioLinea(ctx, { articuloId: 'a9', cantidad: '1', descuentoPct: '' })).toBeNull()
    expect(precioLinea(ctx, { articuloId: 'a1', cantidad: '', descuentoPct: '' })).toBeNull()
    expect(precioLinea(ctx, { articuloId: 'a1', cantidad: '0', descuentoPct: '' })).toBeNull()
  })
})

describe('[RF-VEN-03][E10] totales de la vista previa', () => {
  it('descuento del ítem, envío cobrado y total', () => {
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a1', cantidad: '1', descuentoPct: '10' }], envioCobrado: '15.000' }
    const t = totalesPedido(f, ctx)
    expect(t.subtotal).toBe(18000)
    expect(t.total).toBe(33000)
  })
  it('es la misma cuenta que `calcularTotales` (con la tasa de impuesto del artículo)', () => {
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a2', cantidad: '3', descuentoPct: '' }], descuentoValor: '1.000' }
    expect(totalesPedido(f, ctx)).toEqual(
      calcularTotales({ items: [{ cantidad: 3, precioUnitario: 15000, tasaImpuesto: 19 }], descuentoValor: 1000, envioCobrado: 0 }),
    )
  })
  it('ignora las líneas sin precio o sin cantidad válida', () => {
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a9', cantidad: '1', descuentoPct: '' }] }
    expect(totalesPedido(f, ctx).total).toBe(0)
  })
})

describe('[RF-VEN-01][RF-VEN-03] validación antes de enviar', () => {
  it('un pedido válido no tiene errores', () => {
    expect(validarPedido(base(), ctx, HOY)).toEqual({})
  })
  it('exige cliente y al menos un ítem', () => {
    const e = validarPedido({ ...formVacio() }, ctx, HOY)
    expect(e.cliente).toBeTruthy()
    expect(e.items).toBeTruthy()
  })
  it('cantidad mayor que 0 y descuento entre 0 y 100', () => {
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a1', cantidad: '0', descuentoPct: '120' }] }
    const e = validarPedido(f, ctx, HOY)
    expect(e.lineas?.[0]?.cantidad).toBeTruthy()
    expect(e.lineas?.[0]?.descuento).toBeTruthy()
  })
  it('un artículo sin precio no se puede enviar (E_PRECIO)', () => {
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a9', cantidad: '1', descuentoPct: '' }] }
    expect(validarPedido(f, ctx, HOY).lineas?.[0]?.precio).toBeTruthy()
  })
  it('el descuento global no supera el subtotal y los envíos no son negativos', () => {
    expect(validarPedido({ ...base(), descuentoValor: '25.000' }, ctx, HOY).descuentoValor).toBeTruthy()
    expect(validarPedido({ ...base(), envioCobrado: '-1' }, ctx, HOY).envioCobrado).toBeTruthy()
    expect(validarPedido({ ...base(), envioCosto: 'abc' }, ctx, HOY).envioCosto).toBeTruthy()
  })
  it('cliente nuevo: nombre, teléfono de 7 a 15 dígitos y consentimiento (RF-TER-05)', () => {
    const f: FormPedido = { ...base(), clienteId: '', clienteNuevo: { nombre: '', telefono: '12', consentimiento: false } }
    const e = validarPedido(f, ctx, HOY)
    expect(e.cliente).toBeUndefined() // hay un cliente nuevo en curso
    expect(e.nombreCliente).toBeTruthy()
    expect(e.telefonoCliente).toBeTruthy()
    expect(e.consentimiento).toBeTruthy()
    const ok = { ...f, clienteNuevo: { nombre: 'Tienda Sol', telefono: '300 123 4567', consentimiento: true } }
    expect(validarPedido(ok, ctx, HOY)).toEqual({})
  })
  it('un descuento global igual al subtotal es válido (el servidor solo rechaza si lo supera)', () => {
    expect(validarPedido({ ...base(), descuentoValor: '20.000' }, ctx, HOY)).toEqual({})
  })
  it('una fecha estimada con formato inválido se rechaza', () => {
    expect(validarPedido({ ...base(), fechaEstimada: '05/12/2026' }, ctx, HOY).fechaEstimada).toBeTruthy()
  })
  it('la fecha estimada no puede ser anterior a hoy', () => {
    expect(validarPedido({ ...base(), fechaEstimada: '2026-12-01' }, ctx, HOY).fechaEstimada).toBeTruthy()
    expect(validarPedido({ ...base(), fechaEstimada: '2026-12-05' }, ctx, HOY)).toEqual({})
  })
})

describe('[RF-VEN-01][RN-PRE-02] payload de `pedido_venta.crear` (contrato 0010)', () => {
  let n = 0
  const nuevoId = () => `id-${++n}`

  it('cliente existente: sin totales ni impuesto (los fija el servidor), con precio de lista y pactado', () => {
    n = 0
    const f: FormPedido = {
      ...base(),
      origen: 'whatsapp',
      referencia: 'chat 3',
      entregaTipo: 'transportadora',
      direccionEntrega: 'Cra 5 # 4-3',
      municipioEntrega: 'Zarzal',
      envioCobrado: '15.000',
      envioCosto: '12.000',
      descuentoValor: '500',
      fechaEstimada: '2026-12-05',
      notas: 'Café molido',
      lineas: [
        { articuloId: 'a1', cantidad: '1', descuentoPct: '10' },
        { articuloId: 'a2', cantidad: '2,5', descuentoPct: '' },
      ],
    }
    const d = armarDatosPedido(f, ctx, nuevoId, AHORA)
    expect(d.cliente_nuevo).toBeNull()
    expect(d.pedido).toMatchObject({
      id: 'id-1', cliente_id: 'c1', origen: 'whatsapp', referencia_origen: 'chat 3', entrega_tipo: 'transportadora',
      direccion_entrega: 'Cra 5 # 4-3', municipio_entrega: 'Zarzal', envio_cobrado: 15000, envio_costo: 12000,
      descuento_valor: 500, fecha_entrega_estimada: '2026-12-05', notas: 'Café molido',
    })
    expect(d.items).toEqual([
      { id: 'id-2', articulo_id: 'a1', cantidad: 1, precio_lista: 20000, descuento_pct: 10, precio_unitario: 18000 },
      { id: 'id-3', articulo_id: 'a2', cantidad: 2.5, precio_lista: 15000, descuento_pct: 0, precio_unitario: 15000 },
    ])
    for (const k of ['subtotal', 'impuestos', 'total', 'tasa_impuesto', 'stock_visto_en']) {
      expect(d.pedido).not.toHaveProperty(k)
    }
  })

  it('escalón por cantidad y descuento del ítem a la vez', () => {
    n = 0
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a1', cantidad: '2', descuentoPct: '10' }] }
    const d = armarDatosPedido(f, ctx, nuevoId, AHORA)
    expect(d.items[0]).toMatchObject({ cantidad: 2, precio_lista: 19000, descuento_pct: 10, precio_unitario: 17100 })
  })

  it('cantidad con miles o con coma', () => {
    n = 0
    const f: FormPedido = { ...base(), lineas: [{ articuloId: 'a1', cantidad: '1.500', descuentoPct: '' }, { articuloId: 'a2', cantidad: '2,5', descuentoPct: '' }] }
    expect(armarDatosPedido(f, ctx, nuevoId, AHORA).items.map((i) => i['cantidad'])).toEqual([1500, 2.5])
  })

  it('vacíos opcionales no viajan y los envíos parten en 0', () => {
    n = 0
    const d = armarDatosPedido(base(), ctx, nuevoId, AHORA)
    expect(d.pedido).toMatchObject({ envio_cobrado: 0, envio_costo: 0, descuento_valor: 0, origen: 'whatsapp', entrega_tipo: 'transportadora' })
    expect(d.pedido).not.toHaveProperty('referencia_origen')
    expect(d.pedido).not.toHaveProperty('notas')
    expect(d.pedido).not.toHaveProperty('fecha_entrega_estimada')
  })

  it('cliente nuevo: `cliente_nuevo` con rol cliente, teléfono en dígitos y consentimiento con fecha; sin `cliente_id`', () => {
    n = 0
    const f: FormPedido = { ...base(), clienteId: '', clienteNuevo: { nombre: ' Tienda Sol ', telefono: '300 123 4567', consentimiento: true } }
    const d = armarDatosPedido(f, ctx, nuevoId, AHORA)
    expect(d.pedido).not.toHaveProperty('cliente_id')
    expect(d.cliente_nuevo).toMatchObject({
      nombre: 'Tienda Sol', telefono: '3001234567', es_cliente: true, es_proveedor: false,
      consentimiento_datos: true, consentimiento_en: AHORA.toISOString(),
    })
  })

  it('una decisión de duplicado viaja dentro de `cliente_nuevo`', () => {
    n = 0
    const f: FormPedido = { ...base(), clienteId: '', clienteNuevo: { nombre: 'Tienda Sol', telefono: '3001234567', consentimiento: true } }
    const d = conResolucion(armarDatosPedido(f, ctx, nuevoId, AHORA), { tipo: 'crear_igual' })
    expect(d.cliente_nuevo).toMatchObject({ nombre: 'Tienda Sol', resolucion: { tipo: 'crear_igual' } })
    expect(d.items).toHaveLength(1) // lo demás del pedido no cambia
  })
})

describe('[hallazgo de D-021] fila local para verlo al instante', () => {
  const datos = () => {
    let n = 0
    return armarDatosPedido(
      { ...base(), lineas: [{ articuloId: 'a1', cantidad: '1', descuentoPct: '10' }] },
      ctx,
      () => `id-${++n}`,
      AHORA,
    )
  }
  const res = { pedido_id: 'id-1', cliente_id: 'c1', estado: 'recibido', subtotal: 18000, impuestos: 0, total: 18000, item_ids: ['id-2'] }

  it('con la forma del pull: cabecera, ítems embebidos, sin pagos y con `fecha` (Dexie la indexa)', () => {
    const fila = filaLocalPedido(datos(), res, AHORA)
    expect(fila).toMatchObject({ id: 'id-1', cliente_id: 'c1', estado: 'recibido', subtotal: 18000, total: 18000, origen: 'whatsapp', fecha: AHORA.toISOString() })
    expect(fila['items']).toEqual([expect.objectContaining({ id: 'id-2', pedido_id: 'id-1', articulo_id: 'a1', cantidad: 1, precio_unitario: 18000 })])
    expect(fila['pagos']).toEqual([])
    expect(fila).not.toHaveProperty('updated_at') // si no, el pull no podría sobrescribirla
  })

  it('sin `item_ids` usa los ids enviados', () => {
    const fila = filaLocalPedido(datos(), { pedido_id: 'id-1' }, AHORA)
    expect((fila['items'] as Array<{ id: string }>)[0]!.id).toBe('id-2')
  })

  it('PRECIO_CAMBIO: los ítems quedan con el precio vigente del servidor y el descuento recalculado', () => {
    const r = { ...res, advertencias: [{ codigo: 'PRECIO_CAMBIO', item: 0, articulo_id: 'a1', campo: 'precio_lista', precio_enviado: 20000, precio_actual: 21000 }] }
    const it = (filaLocalPedido(datos(), r, AHORA)['items'] as Array<Record<string, number>>)[0]!
    expect(it['precio_lista']).toBe(21000)
    expect(it['precio_unitario']).toBe(18900) // 21.000 con 10 %
  })

  it('PRECIO_CAMBIO del precio pactado: se usa tal cual', () => {
    const r = { ...res, advertencias: [{ codigo: 'PRECIO_CAMBIO', item: 0, articulo_id: 'a1', campo: 'precio_unitario', precio_enviado: 18000, precio_actual: 17500 }] }
    expect((filaLocalPedido(datos(), r, AHORA)['items'] as Array<Record<string, number>>)[0]!['precio_unitario']).toBe(17500)
  })

  it('advertencias mal formadas no rompen la fila', () => {
    const r = { ...res, advertencias: [null, 'x', { codigo: 'PRECIO_CAMBIO', item: 7, precio_actual: 'caro' }] }
    expect(() => filaLocalPedido(datos(), r, AHORA)).not.toThrow()
  })
})

describe('[hallazgo CAM-56] el cliente nuevo también queda en el teléfono', () => {
  const nuevo = (): FormPedido => ({ ...base(), clienteId: '', clienteNuevo: { nombre: 'Tienda Sol', telefono: '3001234567', consentimiento: true } })
  it('fila de tercero cuando el servidor lo creó con el id enviado', () => {
    let n = 0
    const d = armarDatosPedido(nuevo(), ctx, () => `id-${++n}`, AHORA)
    const id = d.cliente_nuevo!['id'] as string
    expect(terceroNuevoLocal(d, { pedido_id: 'id-1', cliente_id: id })).toMatchObject({ id, nombre: 'Tienda Sol', roles: ['cliente'] })
  })
  it('null si se usó un cliente existente o no hay cliente nuevo', () => {
    let n = 0
    const d = armarDatosPedido(nuevo(), ctx, () => `id-${++n}`, AHORA)
    expect(terceroNuevoLocal(d, { pedido_id: 'id-1', cliente_id: 'otro' })).toBeNull()
    expect(terceroNuevoLocal(armarDatosPedido(base(), ctx, () => 'x', AHORA), { pedido_id: 'p', cliente_id: 'c1' })).toBeNull()
  })
})

describe('[E5][RN-PRE-02] advertencias del servidor en lenguaje claro', () => {
  const nombres = { a1: 'Café Villa Luz 250 g' }
  it('STOCK: pedido aceptado aunque falte stock', () => {
    const t = textoAdvertencias([{ codigo: 'STOCK', articulo_id: 'a1', requerido: 12, disponible: 5 }], nombres)
    expect(t).toEqual([expect.stringMatching(/Café Villa Luz 250 g.*12.*5/)])
  })
  it('PRECIO_CAMBIO: dice el precio vigente', () => {
    const t = textoAdvertencias([{ codigo: 'PRECIO_CAMBIO', articulo_id: 'a1', campo: 'precio_lista', precio_enviado: 20000, precio_actual: 21000 }], nombres)
    expect(t[0]).toMatch(/Café Villa Luz 250 g.*21\.000/)
  })
  it('ignora códigos que no conoce y entradas mal formadas', () => {
    expect(textoAdvertencias([{ codigo: 'OTRA' }, null, 'x'], nombres)).toEqual([])
    expect(textoAdvertencias(undefined, nombres)).toEqual([])
  })
})
