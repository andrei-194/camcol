// T-M4-05a (CAM-58) · RF-VEN-05, RF-VEN-07, RF-VEN-10, RN-VEN-01/02/04, RNF-UX-03, [E11]: lógica del detalle del pedido.
// Sin pantalla: acciones por estado, validación, armado de las ops de CAM-115 y filas locales tras aplicarlas.
import { describe, expect, it } from 'vitest'
import type { Fila } from '../../infra/db/db'
import {
  accionesPedido,
  faltaParaFinalizar,
  armarCambioEstado,
  armarCobro,
  armarEdicionEnvio,
  armarEdicionItems,
  construirVistaPedido,
  formCobroDe,
  formEnvioDe,
  lineasEdicionDe,
  mensajeErrorOp,
  pedidoTrasCobro,
  pedidoTrasEnvio,
  pedidoTrasEstado,
  pedidoTrasItems,
  textoEvento,
  validarCobro,
  validarEnvio,
  validarLineasEdicion,
  validarMotivoPedido,
} from './detalle'

const pedido = (extra: Record<string, unknown> = {}): Fila => ({
  id: 'p1',
  cliente_id: 'c1',
  estado: 'recibido',
  fecha: '2026-12-01T15:00:00Z',
  subtotal: 28000,
  descuento_valor: 0,
  impuestos: 0,
  envio_cobrado: 5000,
  envio_costo: 8000,
  total: 33000,
  entrega_tipo: 'transportadora',
  transportadora: 'Servientrega',
  guia: null,
  direccion_entrega: 'Calle 1',
  municipio_entrega: 'Jardín',
  items: [
    { id: 'i1', pedido_id: 'p1', articulo_id: 'a1', cantidad: 2, precio_lista: 14000, descuento_pct: 0, precio_unitario: 14000, tasa_impuesto: 0 },
  ],
  pagos: [
    { id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-02T10:00:00Z' },
    { id: 'g2', direccion: 'reembolso', valor: 2000, medio: 'efectivo', fecha: '2026-12-03T10:00:00Z' },
  ],
  ...extra,
})

describe('construirVistaPedido', () => {
  it('[RF-VEN-07] arma cabecera, ítems con su subtotal, cobrado neto, saldo y por reembolsar', () => {
    const v = construirVistaPedido(pedido())
    expect(v.total).toBe(33000)
    expect(v.items).toHaveLength(1)
    expect(v.items[0]).toMatchObject({ id: 'i1', articuloId: 'a1', cantidad: 2, precioUnitario: 14000, subtotal: 28000 })
    expect(v.cobrado).toBe(8000)
    expect(v.saldo).toBe(25000)
    expect(v.cobros.map((p) => p.id)).toEqual(['g1', 'g2'])
  })
  it('[RN-PAG-06] por reembolsar solo en cancelado o devuelto, con el cobrado neto', () => {
    expect(construirVistaPedido(pedido()).porReembolsar).toBe(0)
    expect(construirVistaPedido(pedido({ estado: 'cancelado' })).porReembolsar).toBe(8000)
    expect(construirVistaPedido(pedido({ estado: 'devuelto' })).porReembolsar).toBe(8000)
  })
  it('tolera valores faltantes o raros sin romper (ítems sin precio, pagos no arreglo)', () => {
    const v = construirVistaPedido(pedido({ items: [{ id: 'i9', articulo_id: 'a9', cantidad: 'x' }], pagos: 'raro', total: null }))
    expect(v.items[0]?.subtotal).toBeNull()
    expect(v.cobros).toEqual([])
    expect(v.total).toBe(0)
  })
})

describe('accionesPedido [RF-VEN-05][RF-VEN-10]', () => {
  it('recibido: confirmar, cancelar, editar ítems y todo el envío', () => {
    expect(accionesPedido('recibido')).toEqual({ confirmar: true, cancelar: true, devolver: false, editarItems: true, envio: 'todo', cobrar: true, finalizar: false })
  })
  it('confirmado: cancelar, editar ítems y todo el envío y finalizar [RN-VEN-05]', () => {
    expect(accionesPedido('confirmado')).toEqual({ confirmar: false, cancelar: true, devolver: false, editarItems: true, envio: 'todo', cobrar: true, finalizar: true })
  })
  it('finalizado: devolver y solo transportadora y guía', () => {
    expect(accionesPedido('finalizado')).toEqual({ confirmar: false, cancelar: false, devolver: true, editarItems: false, envio: 'guia', cobrar: false, finalizar: false })
  })
  it('cancelado, devuelto o desconocido: nada', () => {
    for (const e of ['cancelado', 'devuelto', 'raro', '']) {
      expect(accionesPedido(e)).toEqual({ confirmar: false, cancelar: false, devolver: false, editarItems: false, envio: 'nada', cobrar: false, finalizar: false })
    }
  })
})

describe('motivo y cambio de estado [RN-VEN-02][RNF-UX-03]', () => {
  it('el motivo no puede quedar vacío ni en blanco', () => {
    expect(validarMotivoPedido('')).toBeTruthy()
    expect(validarMotivoPedido('   ')).toBeTruthy()
    expect(validarMotivoPedido('El cliente ya no lo quiere')).toBeUndefined()
  })
  it('armarCambioEstado: confirmar no lleva motivo; cancelar y devolver sí, sin espacios sobrantes', () => {
    expect(armarCambioEstado('p1', 'confirmado')).toEqual({ pedido_id: 'p1', estado: 'confirmado' })
    expect(armarCambioEstado('p1', 'confirmado', 'x')).toEqual({ pedido_id: 'p1', estado: 'confirmado' })
    expect(armarCambioEstado('p1', 'cancelado', '  Ya no lo quiere ')).toEqual({ pedido_id: 'p1', estado: 'cancelado', motivo: 'Ya no lo quiere' })
    expect(armarCambioEstado('p1', 'devuelto', 'Llegó dañado')).toEqual({ pedido_id: 'p1', estado: 'devuelto', motivo: 'Llegó dañado' })
  })
  it('pedidoTrasEstado deja el estado y el total que contestó el servidor', () => {
    const f = pedidoTrasEstado(pedido(), { pedido_id: 'p1', estado: 'confirmado', total: 33000 })
    expect(f['estado']).toBe('confirmado')
    expect(f['total']).toBe(33000)
    expect(f['items']).toEqual(pedido()['items'])
  })
})

describe('envío [RF-VEN-05][RN-VEN-04]', () => {
  const v = () => construirVistaPedido(pedido())
  it('formEnvioDe arranca con lo guardado, en texto', () => {
    expect(formEnvioDe(v())).toEqual({ transportadora: 'Servientrega', guia: '', entregaTipo: 'transportadora', envioCosto: '8.000', envioCobrado: '5.000' })
  })
  it('validarEnvio: costos en pesos sin decimales y ≥ 0', () => {
    const f = formEnvioDe(v())
    expect(validarEnvio(f)).toEqual({})
    expect(validarEnvio({ ...f, envioCosto: 'abc' }).envioCosto).toBeTruthy()
    expect(validarEnvio({ ...f, envioCobrado: '-5' }).envioCobrado).toBeTruthy()
    expect(validarEnvio({ ...f, envioCosto: '' }).envioCosto).toBeUndefined()
  })
  it('armarEdicionEnvio manda solo lo que cambió; sin cambios devuelve null', () => {
    const f = formEnvioDe(v())
    expect(armarEdicionEnvio(v(), f, 'todo')).toBeNull()
    expect(armarEdicionEnvio(v(), { ...f, guia: ' G-123 ' }, 'todo')).toEqual({ pedido_id: 'p1', guia: 'G-123' })
    expect(armarEdicionEnvio(v(), { ...f, envioCosto: '9.500', entregaTipo: 'propia' }, 'todo')).toEqual({ pedido_id: 'p1', envio_costo: 9500, entrega_tipo: 'propia' })
  })
  it('[egm-lite] un valor guardado con espacios sobrantes no cuenta como cambio', () => {
    const v = construirVistaPedido(pedido({ transportadora: 'Servientrega ' }))
    expect(armarEdicionEnvio(v, formEnvioDe(v), 'todo')).toBeNull()
  })
  it('borrar transportadora o guía manda null', () => {
    const f = formEnvioDe(construirVistaPedido(pedido({ guia: 'G-1' })))
    expect(armarEdicionEnvio(construirVistaPedido(pedido({ guia: 'G-1' })), { ...f, guia: '', transportadora: '' }, 'todo')).toEqual({ pedido_id: 'p1', transportadora: null, guia: null })
  })
  it('[RN-VEN-03] en un pedido finalizado solo viajan transportadora y guía, aunque cambien otros campos', () => {
    const f = formEnvioDe(v())
    expect(armarEdicionEnvio(v(), { ...f, guia: 'F-1', envioCosto: '1', entregaTipo: 'propia' }, 'guia')).toEqual({ pedido_id: 'p1', guia: 'F-1' })
    expect(armarEdicionEnvio(v(), { ...f, envioCosto: '1' }, 'guia')).toBeNull()
  })
  it('pedidoTrasEnvio copia lo que devolvió el servidor, incluido el total', () => {
    const f = pedidoTrasEnvio(pedido(), { pedido_id: 'p1', transportadora: 'Envía', guia: 'Z', entrega_tipo: 'propia', envio_costo: 0, envio_cobrado: 0, total: 28000 })
    expect(f).toMatchObject({ transportadora: 'Envía', guia: 'Z', entrega_tipo: 'propia', envio_costo: 0, envio_cobrado: 0, total: 28000 })
  })
})

describe('edición de ítems [RF-VEN-10]', () => {
  const v = () => construirVistaPedido(pedido())
  it('lineasEdicionDe parte de los ítems actuales con su id', () => {
    expect(lineasEdicionDe(v())).toEqual([{ id: 'i1', articuloId: 'a1', cantidad: '2', descuentoPct: '' }])
  })
  it('validarLineasEdicion: al menos un ítem, cantidad > 0, descuento 0-100, sin artículo repetido', () => {
    expect(validarLineasEdicion([])).toMatchObject({ items: expect.any(String) })
    const ok = [{ id: 'i1', articuloId: 'a1', cantidad: '2', descuentoPct: '' }]
    expect(validarLineasEdicion(ok)).toEqual({})
    expect(validarLineasEdicion([{ ...ok[0]!, cantidad: '0' }]).lineas?.[0]?.cantidad).toBeTruthy()
    expect(validarLineasEdicion([{ ...ok[0]!, descuentoPct: '101' }]).lineas?.[0]?.descuento).toBeTruthy()
    expect(validarLineasEdicion([...ok, { articuloId: 'a1', cantidad: '1', descuentoPct: '' }]).items).toBeTruthy()
  })
  it('armarEdicionItems manda la lista completa, con id solo en los existentes y sin precios', () => {
    const d = armarEdicionItems('p1', [
      { id: 'i1', articuloId: 'a1', cantidad: '3', descuentoPct: '10' },
      { articuloId: 'a2', cantidad: '1,5', descuentoPct: '' },
    ])
    expect(d).toEqual({
      pedido_id: 'p1',
      items: [
        { id: 'i1', articulo_id: 'a1', cantidad: 3, descuento_pct: 10 },
        { articulo_id: 'a2', cantidad: 1.5, descuento_pct: 0 },
      ],
    })
  })
  it('pedidoTrasItems pone los totales y los ids del servidor; conserva el precio de lo que no cambió', () => {
    const lineas = [
      { id: 'i1', articuloId: 'a1', cantidad: '2', descuentoPct: '' },
      { articuloId: 'a2', cantidad: '1', descuentoPct: '' },
    ]
    const f = pedidoTrasItems(pedido(), lineas, { pedido_id: 'p1', subtotal: 50000, impuestos: 0, total: 55000, item_ids: ['i1', 'n2'] })
    expect(f['total']).toBe(55000)
    expect(f['subtotal']).toBe(50000)
    const items = f['items'] as Fila[]
    expect(items.map((i) => i['id'])).toEqual(['i1', 'n2'])
    expect(items[0]?.['precio_unitario']).toBe(14000)
    expect(items[1]?.['articulo_id']).toBe('a2')
    expect(items[1]?.['precio_unitario']).toBeUndefined()
  })
})

describe('mensajeErrorOp: códigos del servidor en lenguaje claro', () => {
  it.each([
    ['E_ESTADO', /estado/i],
    ['E_STOCK', /stock/i],
    ['E_PAGO', /pag/i],
    ['E_ENVIO', /env/i],
    ['E_TOTAL', /cobrado/i],
    ['E_PRECIO', /precio/i],
    ['E_REF', /no existe|no está/i],
    ['E_SOBREPAGO', /saldo/i],
  ])('%s', (codigo, patron) => {
    expect(mensajeErrorOp(codigo, 'texto del servidor')).toMatch(patron)
  })
  it('[egm-lite] DATOS_INVALIDOS del descuento se explica y ningún mensaje trae el prefijo del código', () => {
    const m = mensajeErrorOp('DATOS_INVALIDOS', 'DATOS_INVALIDOS: el descuento (5000) supera el subtotal (3000)')
    expect(m).toMatch(/descuento/i)
    expect(m).toMatch(/subtotal/i)
    expect(m).not.toMatch(/DATOS_INVALIDOS/)
    expect(mensajeErrorOp('DATOS_INVALIDOS', 'DATOS_INVALIDOS: la cantidad del item 0 debe ser mayor que cero')).toBe('la cantidad del item 0 debe ser mayor que cero')
  })
  it('un código desconocido muestra el mensaje del servidor; sin mensaje, uno genérico', () => {
    expect(mensajeErrorOp('RARO', 'algo pasó')).toBe('algo pasó')
    expect(mensajeErrorOp('RARO', '')).toMatch(/no se pudo/i)
  })
})

describe('textoEvento [RF-VEN-07]', () => {
  it('describe el cambio de estado con su motivo', () => {
    expect(textoEvento({ estado_anterior: 'recibido', estado_nuevo: 'confirmado', motivo: null })).toBe('Recibido → Confirmado')
    expect(textoEvento({ estado_anterior: 'confirmado', estado_nuevo: 'cancelado', motivo: 'Ya no lo quiere' })).toBe('Confirmado → Cancelado · Ya no lo quiere')
    expect(textoEvento({ estado_anterior: null, estado_nuevo: 'recibido', motivo: null })).toBe('Recibido')
  })
})

describe('cobro [RF-PAG-01][RF-PAG-05][RN-PAG-02] (T-M4-06)', () => {
  const v = construirVistaPedido(pedido({ estado: 'confirmado' })) // total 33.000, cobrado neto 8.000, saldo 25.000
  const hoy = '2026-12-08'
  it('formCobroDe propone el saldo completo, efectivo y hoy', () => {
    expect(formCobroDe(v, hoy)).toEqual({ valor: '25.000', medio: 'efectivo', fecha: hoy, referencia: '' })
  })
  it('validarCobro: valor entero > 0 y hasta el saldo; medio conocido; fecha no futura', () => {
    const ok = formCobroDe(v, hoy)
    expect(validarCobro(ok, v, hoy)).toEqual({})
    expect(validarCobro({ ...ok, valor: '10000' }, v, hoy)).toEqual({}) // parcial
    expect(validarCobro({ ...ok, valor: '' }, v, hoy).valor).toMatch(/valor/i)
    expect(validarCobro({ ...ok, valor: '10.5' }, v, hoy).valor).toMatch(/entero/i)
    expect(validarCobro({ ...ok, valor: '0' }, v, hoy).valor).toMatch(/mayor que cero/i)
    expect(validarCobro({ ...ok, valor: '25001' }, v, hoy).valor).toMatch(/saldo/i)
    expect(validarCobro({ ...ok, medio: 'bitcoin' }, v, hoy).medio).toBeTruthy()
    expect(validarCobro({ ...ok, fecha: '' }, v, hoy).fecha).toBeTruthy()
    expect(validarCobro({ ...ok, fecha: '2026-12-09' }, v, hoy).fecha).toMatch(/futura/i)
  })
  it('armarCobro: id fijo, valor en número y referencia solo si se escribió', () => {
    const f = { valor: '10.000', medio: 'nequi', fecha: hoy, referencia: '  ' }
    expect(armarCobro('p1', f, 'g9')).toEqual({ id: 'g9', pedido_id: 'p1', valor: 10000, medio: 'nequi', fecha: hoy })
    expect(armarCobro('p1', { ...f, referencia: ' M123 ' }, 'g9')).toEqual({ id: 'g9', pedido_id: 'p1', valor: 10000, medio: 'nequi', fecha: hoy, referencia: 'M123' })
  })
  it('pedidoTrasCobro agrega el cobro con el id del servidor y el saldo baja', () => {
    const d = armarCobro('p1', { valor: '25.000', medio: 'nequi', fecha: hoy, referencia: '' }, 'g9')
    const fila = pedidoTrasCobro(pedido({ estado: 'confirmado' }), d, { pago_id: 'g9', saldo: 0 })
    const vista = construirVistaPedido(fila)
    expect(vista.cobros.map((c) => c.id)).toEqual(['g1', 'g2', 'g9'])
    expect(vista.saldo).toBe(0)
  })
  it('[egm-lite 5] pedidoTrasCobro no duplica un pago que el pull ya trajo', () => {
    const d = armarCobro('p1', { valor: '25.000', medio: 'nequi', fecha: hoy, referencia: '' }, 'g9')
    const fila = pedidoTrasCobro(pedidoTrasCobro(pedido({ estado: 'confirmado' }), d, { pago_id: 'g9' }), d, { pago_id: 'g9' })
    const vista = construirVistaPedido(fila)
    expect(vista.cobros.map((c) => c.id)).toEqual(['g1', 'g2', 'g9'])
    expect(vista.saldo).toBe(0)
  })
})

describe('faltaParaFinalizar [RF-VEN-05]', () => {
  const falta = (entrega_tipo: string, envio_costo: number) => faltaParaFinalizar(construirVistaPedido({ id: 'p1', estado: 'confirmado', entrega_tipo, envio_costo }))
  it('con transportadora exige costo de envío mayor que cero', () => {
    expect(falta('transportadora', 0)).toMatch(/costo del envío/)
    expect(falta('transportadora', 8000)).toBeUndefined()
  })
  it('entrega propia o recoge el cliente no exigen costo; sin tipo de entrega no se puede', () => {
    expect(falta('propia', 0)).toBeUndefined()
    expect(falta('recoge', 0)).toBeUndefined()
    expect(falta('', 0)).toMatch(/tipo de entrega/)
  })
})
