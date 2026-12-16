// Lista de pedidos de venta (T-M4-04, CAM-57, D-024). RF-VEN-06, RN-PAG-01. Datos ficticios.
import { describe, expect, it } from 'vitest'
import type { Fila } from '../../infra/db/db'
import { FILTROS_VACIOS, contarVistas, filaVenta, filtrarPedidos, type FiltrosVentas } from './lista'

const pedido = (id: string, extra: Record<string, unknown> = {}): Fila => ({
  id, cliente_id: 'c1', estado: 'recibido', origen: 'whatsapp', total: 50000, fecha: '2026-12-02T15:00:00Z', items: [], pagos: [], ...extra,
})
const clientes: Fila[] = [
  { id: 'c1', nombre: 'Cafetería La Plaza', telefono: '3101112233', numero_documento: '900123456' },
  { id: 'c2', nombre: 'Tienda Sol', telefono: '3205550000' },
  { id: 'c3', nombre: 'Doña Ñoña', telefono: '3001112222', deleted_at: '2026-11-01T10:00:00Z' }, // borrado: sus pedidos siguen
]
const f = (p: Partial<FiltrosVentas> = {}): FiltrosVentas => ({ ...FILTROS_VACIOS, ...p })
const ids = (r: Fila[]) => r.map((x) => x.id)

const todos: Fila[] = [
  pedido('p1', { estado: 'recibido', fecha: '2026-12-02T15:00:00Z' }),
  pedido('p2', { estado: 'confirmado', cliente_id: 'c2', origen: 'web', total: 100000, fecha: '2026-12-01T15:00:00Z', pagos: [{ direccion: 'cobro', valor: 30000 }] }),
  pedido('p3', { estado: 'finalizado', total: 20000, fecha: '2026-11-20T15:00:00Z' }),
  pedido('p4', { estado: 'cancelado', cliente_id: 'c2', origen: 'manual', total: 8000, fecha: '2026-11-25T15:00:00Z' }),
  pedido('p5', { estado: 'recibido', cliente_id: 'c3', fecha: '2026-11-28T15:00:00Z' }),
]

describe('[RF-VEN-06] orden: el más reciente primero', () => {
  it('ordena por fecha descendente y deja al final los que no traen una fecha válida', () => {
    const r = filtrarPedidos([...todos, pedido('p6', { fecha: undefined }), pedido('p7', { fecha: 'no es fecha' })], clientes, f())
    expect(ids(r)).toEqual(['p1', 'p2', 'p5', 'p4', 'p3', 'p6', 'p7'])
  })
})

describe('[RF-VEN-06] vistas «Por confirmar» y «Esperando pago»', () => {
  it('son atajos del filtro de estado: recibido y confirmado', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ estado: 'recibido' })))).toEqual(['p1', 'p5'])
    expect(ids(filtrarPedidos(todos, clientes, f({ estado: 'confirmado' })))).toEqual(['p2'])
  })
  it('los contadores salen de todos los pedidos locales, sin importar los demás filtros', () => {
    expect(contarVistas(todos)).toEqual({ todos: 5, recibido: 2, confirmado: 1 })
    expect(contarVistas([])).toEqual({ todos: 0, recibido: 0, confirmado: 0 })
  })
})

describe('[RF-VEN-06] filtros', () => {
  it('estado y origen', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ estado: 'cancelado' })))).toEqual(['p4'])
    expect(ids(filtrarPedidos(todos, clientes, f({ origen: 'web' })))).toEqual(['p2'])
    expect(ids(filtrarPedidos(todos, clientes, f({ estado: 'recibido', origen: 'web' })))).toEqual([])
  })

  it('cliente: por nombre sin tildes ni mayúsculas, por teléfono y por documento', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ texto: 'cafeteria' })))).toEqual(['p1', 'p3'])
    expect(ids(filtrarPedidos(todos, clientes, f({ texto: '320 555' })))).toEqual(['p2', 'p4'])
    expect(ids(filtrarPedidos(todos, clientes, f({ texto: '900123456' })))).toEqual(['p1', 'p3'])
    expect(ids(filtrarPedidos(todos, clientes, f({ texto: 'nonia' })))).toEqual([])
  })

  it('un cliente borrado sigue sirviendo para buscar sus pedidos (históricos)', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ texto: 'doña ñoña' })))).toEqual(['p5'])
  })

  it('rango de fechas por día de Bogotá, con los dos extremos incluidos', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ desde: '2026-12-01', hasta: '2026-12-02' })))).toEqual(['p1', 'p2'])
    expect(ids(filtrarPedidos(todos, clientes, f({ desde: '2026-12-02' })))).toEqual(['p1'])
    expect(ids(filtrarPedidos(todos, clientes, f({ hasta: '2026-11-25' })))).toEqual(['p4', 'p3'])
    // 03:00 UTC del 3 de diciembre es 22:00 del 2 en Bogotá
    const tarde = [pedido('t', { fecha: '2026-12-03T03:00:00Z' })]
    expect(ids(filtrarPedidos(tarde, clientes, f({ desde: '2026-12-02', hasta: '2026-12-02' })))).toEqual(['t'])
    expect(ids(filtrarPedidos(tarde, clientes, f({ desde: '2026-12-03' })))).toEqual([])
  })

  it('con rango de fechas, los pedidos sin fecha válida no entran', () => {
    expect(ids(filtrarPedidos([pedido('x', { fecha: undefined })], clientes, f({ desde: '2026-01-01' })))).toEqual([])
  })

  it('una fila local incompleta o rara nunca tira abajo el filtro', () => {
    const raros: Fila[] = [{ id: 'r1' }, { id: 'r2', cliente_id: 'nadie', total: 'mucho', pagos: 'x', items: null }, { id: 'r3', estado: 5 }]
    expect(() => filtrarPedidos(raros, clientes, f({ texto: 'a', estado: 'recibido', origen: 'web', desde: '2026-01-01' }))).not.toThrow()
    expect(ids(filtrarPedidos(raros, clientes, f()))).toEqual(['r1', 'r2', 'r3'])
  })
})

describe('[RF-VEN-06][RN-PAG-01] la fila de la lista', () => {
  const nombres = new Map(clientes.map((c) => [String(c.id), String(c['nombre'])]))

  it('cliente, estado, total, fecha, origen y saldo (total − cobrado neto)', () => {
    expect(filaVenta(todos[1]!, nombres)).toEqual({
      id: 'p2', cliente: 'Tienda Sol', estado: 'confirmado', total: 100000, saldo: 70000, fecha: '2026-12-01T15:00:00Z', origen: 'web',
    })
  })
  it('un reembolso baja el cobrado neto y sube el saldo', () => {
    const p = pedido('p', { estado: 'confirmado', total: 100000, pagos: [{ direccion: 'cobro', valor: 60000 }, { direccion: 'reembolso', valor: 10000 }] })
    expect(filaVenta(p, nombres).saldo).toBe(50000)
  })
  it('un cliente borrado conserva su nombre; uno que no se conoce dice «Cliente sin nombre»; sin cargar los clientes no inventa nada', () => {
    expect(filaVenta(todos[4]!, nombres).cliente).toBe('Doña Ñoña')
    expect(filaVenta(pedido('z', { cliente_id: 'nadie' }), nombres).cliente).toBe('Cliente sin nombre')
    expect(filaVenta(todos[0]!, null).cliente).toBe('…')
  })
  it('campos faltantes o malos dan valores seguros', () => {
    expect(filaVenta({ id: 'r', total: 'mucho', pagos: 'x' }, nombres)).toMatchObject({ id: 'r', total: 0, saldo: 0, estado: '', origen: '' })
  })
})

describe('[RF-VEN-06] pedidos borrados, números estrictos y fechas raras (hallazgos de egm-lite)', () => {
  it('un pedido con deleted_at no sale en la lista ni en los contadores', () => {
    const con = [...todos, pedido('b', { deleted_at: '2026-12-01T10:00:00Z', estado: 'recibido' })]
    expect(ids(filtrarPedidos(con, clientes, f()))).not.toContain('b')
    expect(contarVistas(con)).toEqual({ todos: 5, recibido: 2, confirmado: 1 })
  })

  it('total y valor de pagos solo cuentan si son números de verdad: «», null, true o [] no valen 0 ni 1 por accidente', () => {
    for (const malo of ['', '  ', null, true, [], {}, 'abc']) {
      expect(filaVenta(pedido('x', { total: malo }), null).total).toBe(0)
    }
    expect(filaVenta(pedido('x', { total: '75000' }), null).total).toBe(75000)
    const pagos = [{ direccion: 'cobro', valor: true }, { direccion: 'cobro', valor: '' }, { direccion: 'cobro', valor: null }, { direccion: 'cobro', valor: '20000' }]
    expect(filaVenta(pedido('x', { total: 100000, pagos }), null).saldo).toBe(80000)
  })

  it('Desde posterior a Hasta no devuelve nada', () => {
    expect(ids(filtrarPedidos(todos, clientes, f({ desde: '2026-12-02', hasta: '2026-12-01' })))).toEqual([])
  })

  it('una fecha de calendario (AAAA-MM-DD, sin hora) cae en su mismo día', () => {
    const dia = [pedido('d', { fecha: '2026-12-02' })]
    expect(ids(filtrarPedidos(dia, clientes, f({ desde: '2026-12-02', hasta: '2026-12-02' })))).toEqual(['d'])
    expect(ids(filtrarPedidos(dia, clientes, f({ hasta: '2026-12-01' })))).toEqual([])
  })

  it('un estado desconocido se lista y solo se encuentra con «Todos»', () => {
    const raro = [pedido('e', { estado: 'archivado' })]
    expect(ids(filtrarPedidos(raro, clientes, f()))).toEqual(['e'])
    expect(ids(filtrarPedidos(raro, clientes, f({ estado: 'recibido' })))).toEqual([])
    expect(contarVistas(raro)).toEqual({ todos: 1, recibido: 0, confirmado: 0 })
  })
})
