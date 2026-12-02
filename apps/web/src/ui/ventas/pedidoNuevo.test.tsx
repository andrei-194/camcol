// Pantalla «Nuevo pedido» (T-M4-02, CAM-56, D-022): solo con conexión. RF-VEN-01/02/03/08, RN-PRE-01/02, RF-TER-04/05,
// RNF-UX-05, [E3], [E5], [E10], D-009. Datos ficticios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { AuthProvider } from '../../application/auth/AuthProvider'
import type { CatalogoApi } from '../../application/catalogo/catalogoApi'
import { CatalogoProvider } from '../../application/catalogo/contexto'
import { CaminoDB } from '../../infra/db/db'
import { crearPendientesService } from '../../infra/sync/pendientesService'
import { crearServidorSimulado, type ServidorSimulado } from '../../infra/sync/servidorSimulado'
import { crearEscritor } from '../../infra/sync/writer'
import { AppRoutes } from '../../routes'
import { servicioFalso } from '../../test/servicioAuthFalso'
import { PendientesProvider } from '../pendientes/contexto'
import { PedidoNuevo } from './PedidoNuevo'

let db: CaminoDB
let srv: ServidorSimulado
let enLinea = true
let refrescar: Mock<() => Promise<void>>

const art = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, producto_id: 'pr1', nombre, unidad_inventario: 'und', activo: true, tasa_impuesto: 0, ...extra,
})

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  srv = crearServidorSimulado()
  enLinea = true
  refrescar = vi.fn(async () => {})
  await db.open()
  await db.productos.put({ id: 'pr1', nombre: 'Café Villa Luz', activo: true })
  await db.articulos.bulkPut([
    art('a1', 'Café Villa Luz 250 g'),
    art('a2', 'Café Villa Luz 500 g'),
    art('a3', 'Panela en bloque'),
    art('a4', 'Mermelada de mora'),
    art('a5', 'Artículo retirado', { activo: false }),
  ])
  await db.listas_precio.bulkPut([
    { id: 'pub', nombre: 'Público', es_publica: true },
    { id: 'may', nombre: 'Mayorista', es_publica: false },
  ])
  await db.precios.bulkPut([
    { id: 'p1', lista_id: 'pub', articulo_id: 'a1', precio: 20000, cantidad_minima: 1 },
    { id: 'p2', lista_id: 'pub', articulo_id: 'a2', precio: 38000, cantidad_minima: 1 },
    { id: 'p3', lista_id: 'pub', articulo_id: 'a3', precio: 6000, cantidad_minima: 1 },
    { id: 'p4', lista_id: 'may', articulo_id: 'a1', precio: 18000, cantidad_minima: 1 },
    { id: 'p5', lista_id: 'pub', articulo_id: 'a5', precio: 1000, cantidad_minima: 1 },
    { id: 'p6', lista_id: 'pub', articulo_id: 'a1', precio: 19000, cantidad_minima: 2 },
  ])
  await db.terceros.bulkPut([
    { id: 'c1', nombre: 'Cafetería La Plaza', telefono: '3101112233', municipio: 'Zarzal', direccion: 'Calle 8 # 5-2', roles: ['cliente'], es_cliente: true, lista_precio_id: 'may' },
    { id: 'c2', nombre: 'Tienda Sol', telefono: '3205550000', roles: ['cliente'], es_cliente: true, lista_precio_id: null },
    { id: 'p1', nombre: 'Finca La Tulia', roles: ['proveedor'], es_proveedor: true },
    { id: 'c9', nombre: 'Cliente Borrado', roles: ['cliente'], es_cliente: true, deleted_at: '2026-11-01T10:00:00Z' },
  ])
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

const apiCatalogo = {} as unknown as CatalogoApi
const sinRed = () => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
}

function montar(ruta = '/ventas/nuevo') {
  const servicio = crearPendientesService({ db, api: srv })
  const escritor = crearEscritor({ db, api: srv, enLinea: () => enLinea })
  return render(
    <CatalogoProvider db={db} api={apiCatalogo} refrescar={refrescar}>
      <PendientesProvider db={db} servicio={servicio} escritor={escritor}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/ventas/nuevo" element={<PedidoNuevo />} />
            <Route path="/ventas" element={<p>Pantalla de ventas</p>} />
            <Route path="/terceros/:id" element={<p>Ficha del tercero</p>} />
          </Routes>
        </MemoryRouter>
      </PendientesProvider>
    </CatalogoProvider>,
  )
}

const escribir = (etiqueta: RegExp | string, valor: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
const agregar = async (nombre: string) => fireEvent.click(await screen.findByRole('button', { name: `Agregar ${nombre}` }))
const elegirCliente = async (busqueda: string, nombre: RegExp) => {
  escribir('Buscar cliente', busqueda)
  fireEvent.click(await screen.findByRole('button', { name: nombre }))
}
const crear = () => fireEvent.click(screen.getByRole('button', { name: 'Crear pedido' }))
const enviado = () => srv.llamadas[0]![0]!.datos as { pedido: Record<string, unknown>; cliente_nuevo: Record<string, unknown> | null; items: Array<Record<string, unknown>> }
const respuestaOk = (extra: Record<string, unknown> = {}) => {
  srv.manejadores['pedido_venta.crear'] = (op) => {
    const d = op.datos as { pedido: { id: string; cliente_id?: string }; cliente_nuevo?: { id?: string }; items: Array<{ id: string }> }
    return { status: 'ok', resultado: { pedido_id: d.pedido.id, cliente_id: d.pedido.cliente_id ?? d.cliente_nuevo?.id, estado: 'recibido', subtotal: 20000, impuestos: 0, total: 20000, item_ids: d.items.map((i) => i.id), advertencias: [], ...extra } }
  }
}

describe('[RF-VEN-01][RNF-UX-05] catálogo y cliente', () => {
  it('ofrece un botón por artículo activo, y deshabilita el que no tiene precio', async () => {
    montar()
    expect(await screen.findByRole('button', { name: 'Agregar Café Villa Luz 250 g' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Agregar Panela en bloque' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Artículo retirado/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Agregar Mermelada de mora' })).toBeDisabled()
    expect(screen.getByText(/sin precio/i)).toBeInTheDocument()
  })

  it('el buscador de cliente filtra por nombre, teléfono o documento y no ofrece borrados ni proveedores', async () => {
    montar()
    escribir('Buscar cliente', 'plaza')
    expect(await screen.findByRole('button', { name: /Cafetería La Plaza/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Tienda Sol/ })).toBeNull()
    escribir('Buscar cliente', '3205550000')
    expect(await screen.findByRole('button', { name: /Tienda Sol/ })).toBeInTheDocument()
    escribir('Buscar cliente', 'borrado')
    expect(screen.queryByRole('button', { name: /Cliente Borrado/ })).toBeNull()
    escribir('Buscar cliente', 'tulia')
    expect(screen.queryByRole('button', { name: /Finca La Tulia/ })).toBeNull()
  })

  it('al elegir cliente precarga dirección y municipio de entrega, y se puede cambiar', async () => {
    montar()
    await elegirCliente('plaza', /Cafetería La Plaza/)
    expect(screen.getByText(/Cliente: Cafetería La Plaza/)).toBeInTheDocument()
    expect(screen.getByLabelText('Dirección de entrega')).toHaveValue('Calle 8 # 5-2')
    expect(screen.getByLabelText('Municipio de entrega')).toHaveValue('Zarzal')
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar cliente' }))
    expect(screen.getByLabelText('Buscar cliente')).toBeInTheDocument()
  })
})

describe('[RF-VEN-02][RN-PRE-01] precio automático', () => {
  it('usa la lista del cliente y la recalcula si se cambia de cliente', async () => {
    montar()
    await elegirCliente('plaza', /Cafetería La Plaza/) // lista «Mayorista»
    await agregar('Café Villa Luz 250 g')
    const linea = await screen.findByRole('group', { name: 'Artículo 1' })
    expect(within(linea).getByText(/18\.000/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar cliente' }))
    await elegirCliente('sol', /Tienda Sol/) // lista pública
    expect(within(screen.getByRole('group', { name: 'Artículo 1' })).getByText(/20\.000/)).toBeInTheDocument()
  })

  it('un toque agrega el artículo con cantidad 1 y otro toque suma 1; se puede quitar', async () => {
    montar()
    await agregar('Panela en bloque')
    expect(screen.getByLabelText('Cantidad 1')).toHaveValue('1')
    await agregar('Panela en bloque')
    expect(screen.getByLabelText('Cantidad 1')).toHaveValue('2')
    fireEvent.click(screen.getByRole('button', { name: 'Quitar artículo 1' }))
    expect(screen.queryByLabelText('Cantidad 1')).toBeNull()
  })

  it('[E10] el descuento del ítem y el envío cobrado se ven en los totales', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Café Villa Luz 250 g')
    escribir('Descuento 1 (%)', '10')
    escribir('Envío cobrado', '15.000')
    const totales = screen.getByRole('region', { name: 'Totales del pedido' })
    expect(within(totales).getByText(/18\.000/)).toBeInTheDocument() // subtotal con 10 %
    expect(within(totales).getByText(/33\.000/)).toBeInTheDocument() // total con envío
  })
})

describe('[RF-VEN-01][E3][RNF-UX-05] crear un pedido típico', () => {
  it('cliente existente y 3 ítems a precio de lista en 6 acciones o menos', async () => {
    respuestaOk()
    montar()
    let acciones = 0
    escribir('Buscar cliente', 'sol'); acciones++
    fireEvent.click(await screen.findByRole('button', { name: /Tienda Sol/ })); acciones++
    for (const nombre of ['Café Villa Luz 250 g', 'Café Villa Luz 500 g', 'Panela en bloque']) {
      await agregar(nombre); acciones++
    }
    crear(); acciones++
    expect(await screen.findByText(/pedido creado/i)).toBeInTheDocument()
    expect(acciones).toBeLessThanOrEqual(6)
    const d = enviado()
    expect(d.pedido).toMatchObject({ cliente_id: 'c2', origen: 'whatsapp', entrega_tipo: 'transportadora' })
    expect(d.cliente_nuevo).toBeNull()
    expect(d.items.map((i) => [i.articulo_id, i.cantidad, i.precio_lista, i.precio_unitario])).toEqual([
      ['a1', 1, 20000, 20000],
      ['a2', 1, 38000, 38000],
      ['a3', 1, 6000, 6000],
    ])
    expect(await db.outbox.count()).toBe(0) // solo con conexión: nunca se encola
  })

  it('el pedido queda en el teléfono al instante (con la forma del pull) y se pide el pull en segundo plano', async () => {
    respuestaOk()
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Café Villa Luz 250 g')
    crear()
    await screen.findByText(/pedido creado/i)
    const id = (enviado().pedido as { id: string }).id
    const fila = await db.pedidos_venta.get(id)
    expect(fila).toMatchObject({ cliente_id: 'c2', estado: 'recibido', total: 20000 })
    expect((fila?.['items'] as unknown[]).length).toBe(1)
    expect(refrescar).toHaveBeenCalledTimes(1)
  })

  it('[E5] un pedido sin stock suficiente se crea igual y avisa en lenguaje claro', async () => {
    respuestaOk({ advertencias: [{ codigo: 'STOCK', item: 0, articulo_id: 'a1', requerido: 12, disponible: 5 }, { codigo: 'PRECIO_CAMBIO', item: 0, articulo_id: 'a1', campo: 'precio_lista', precio_enviado: 20000, precio_actual: 21000 }] })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Café Villa Luz 250 g')
    crear()
    expect(await screen.findByText(/pedido creado/i)).toBeInTheDocument()
    expect(screen.getByText(/Café Villa Luz 250 g.*12.*5/)).toBeInTheDocument()
    expect(screen.getByText(/Café Villa Luz 250 g.*21\.000/)).toBeInTheDocument()
  })

  it('«Crear otro pedido» limpia el formulario; «Ir a ventas» lleva a la lista', async () => {
    respuestaOk()
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    crear()
    await screen.findByText(/pedido creado/i)
    expect(screen.getByRole('link', { name: 'Ir a ventas' })).toHaveAttribute('href', '/ventas')
    fireEvent.click(screen.getByRole('button', { name: 'Crear otro pedido' }))
    expect(await screen.findByLabelText('Buscar cliente')).toHaveValue('')
    expect(screen.queryByLabelText('Cantidad 1')).toBeNull()
  })

  it('doble envío: crea un solo pedido', async () => {
    let soltar = () => {}
    srv.manejadores['pedido_venta.crear'] = () => ({ status: 'ok', resultado: { pedido_id: 'x', estado: 'recibido', subtotal: 1, impuestos: 0, total: 1, item_ids: [], advertencias: [] } })
    const original = srv.aplicar.bind(srv)
    srv.aplicar = (ops, signal) => new Promise((res) => { soltar = () => res(original(ops, signal)) })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    const formulario = screen.getByRole('button', { name: 'Crear pedido' }).closest('form')!
    fireEvent.submit(formulario)
    fireEvent.submit(formulario)
    soltar()
    await screen.findByText(/pedido creado/i)
    expect(srv.llamadas).toHaveLength(1)
  })
})

describe('[RF-VEN-01][RF-TER-05][RF-TER-04] cliente nuevo desde el pedido', () => {
  const llenarNuevo = async (consentimiento = true) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente nuevo' }))
    escribir('Nombre del cliente', 'Tienda Esperanza')
    escribir('Teléfono del cliente', '300 123 4567')
    if (consentimiento) fireEvent.click(screen.getByRole('checkbox', { name: /autoriza.*datos/i }))
    await agregar('Panela en bloque')
  }

  it('manda `cliente_nuevo` con consentimiento y sin `cliente_id`', async () => {
    respuestaOk()
    montar()
    await llenarNuevo()
    crear()
    await screen.findByText(/pedido creado/i)
    const d = enviado()
    expect(d.pedido).not.toHaveProperty('cliente_id')
    expect(d.cliente_nuevo).toMatchObject({ nombre: 'Tienda Esperanza', telefono: '3001234567', es_cliente: true, consentimiento_datos: true })
  })

  it('sin consentimiento no se envía y lo dice', async () => {
    montar()
    await llenarNuevo(false)
    crear()
    expect(await screen.findByText(/consentimiento de datos es obligatorio/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('un posible duplicado se decide en la pantalla: «Usar a …» reenvía con la resolución y no se guardó nada antes', async () => {
    const candidato = { id: 'c2', nombre: 'Tienda Sol', telefono: '3205550000', municipio: 'Zarzal' }
    srv.manejadores['pedido_venta.crear'] = (op) => {
      const d = op.datos as { cliente_nuevo?: { resolucion?: unknown }; pedido: { id: string }; items: Array<{ id: string }> }
      return d.cliente_nuevo?.resolucion
        ? { status: 'ok', resultado: { pedido_id: d.pedido.id, cliente_id: 'c2', estado: 'recibido', subtotal: 6000, impuestos: 0, total: 6000, item_ids: d.items.map((i) => i.id), advertencias: [] } }
        : { status: 'revision', resultado: { candidatos: [candidato] } }
    }
    montar()
    await llenarNuevo()
    crear()
    expect(await screen.findByText(/posible duplicado/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(0)
    expect(await db.pedidos_venta.count()).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Usar a Tienda Sol' }))
    expect(await screen.findByText(/pedido creado/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(2)
    expect((srv.llamadas[1]![0]!.datos as { cliente_nuevo: { resolucion: unknown } }).cliente_nuevo.resolucion).toEqual({ tipo: 'usar_existente', tercero_id: 'c2' })
  })

  it('«Crear de todos modos» reenvía con `crear_igual`', async () => {
    srv.manejadores['pedido_venta.crear'] = (op) => {
      const d = op.datos as { cliente_nuevo?: { resolucion?: unknown }; pedido: { id: string }; items: Array<{ id: string }> }
      return d.cliente_nuevo?.resolucion
        ? { status: 'ok', resultado: { pedido_id: d.pedido.id, cliente_id: 'nuevo', estado: 'recibido', subtotal: 6000, impuestos: 0, total: 6000, item_ids: d.items.map((i) => i.id), advertencias: [] } }
        : { status: 'revision', resultado: { candidatos: [{ id: 'c2', nombre: 'Tienda Sol' }] } }
    }
    montar()
    await llenarNuevo()
    crear()
    fireEvent.click(await screen.findByRole('button', { name: 'Crear de todos modos' }))
    await screen.findByText(/pedido creado/i)
    expect((srv.llamadas[1]![0]!.datos as { cliente_nuevo: { resolucion: unknown } }).cliente_nuevo.resolucion).toEqual({ tipo: 'crear_igual' })
  })
})

describe('[RF-VEN-03][RF-VEN-08][D-009] validación, rechazos y sin conexión', () => {
  it('sin cliente ni ítems no se envía y lo dice', async () => {
    montar()
    await screen.findByRole('button', { name: 'Crear pedido' })
    crear()
    expect(await screen.findByText(/elige un cliente/i)).toBeInTheDocument()
    expect(screen.getByText(/agrega al menos un artículo/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('un descuento global mayor que el subtotal no se envía', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    escribir('Descuento global', '7.000')
    crear()
    expect(await screen.findByText(/no puede superar el subtotal/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('sin conexión dice «Requiere conexión», no encola ni envía y conserva lo escrito', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    escribir('Notas', 'Café molido')
    sinRed()
    crear()
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
    expect(await db.outbox.count()).toBe(0)
    expect(screen.getByLabelText('Notas')).toHaveValue('Café molido')
    expect(screen.getByLabelText('Cantidad 1')).toHaveValue('1')
  })

  it('si la red falla al enviar, no se encola (los pedidos son solo en línea) y se conserva el formulario', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    srv.caido = true
    crear()
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(0)
    expect(screen.getByLabelText('Cantidad 1')).toBeInTheDocument()
  })

  it('un rechazo del servidor se muestra y no se pierde lo escrito', async () => {
    srv.manejadores['pedido_venta.crear'] = () => ({ status: 'error', error: { codigo: 'E_PRECIO', mensaje: 'El artículo no tiene precio en ninguna lista' } })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    crear()
    expect(await screen.findByText(/no tiene precio en ninguna lista/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Cantidad 1')).toBeInTheDocument()
    expect(await db.pedidos_venta.count()).toBe(0)
  })

  it('sesión vencida (401): lo dice y no encola', async () => {
    srv.forzar.push({ clase: 'no_aplicado', http: 401, mensaje: 'JWT expired' })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    crear()
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(0)
    expect(await db.pedidos_venta.count()).toBe(0)
  })
})

describe('[hallazgo CAM-56] reintentos, fila local y cliente', () => {
  it('[P1] si el servidor aplica y la respuesta se pierde, avisa que puede estar creado y el reintento NO duplica', async () => {
    respuestaOk()
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    srv.perderRespuesta = true
    crear()
    expect(await screen.findByText(/puede que el pedido ya se haya creado/i)).toBeInTheDocument()
    expect(screen.queryByText(/no se guardó nada/i)).toBeNull()
    crear()
    expect(await screen.findByText(/pedido creado/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(2)
    expect(srv.llamadas[1]![0]!.op_id).toBe(srv.llamadas[0]![0]!.op_id) // el mismo intento: el servidor lo reconoce
    expect((srv.llamadas[1]![0]!.datos as { pedido: { id: string } }).pedido.id).toBe((srv.llamadas[0]![0]!.datos as { pedido: { id: string } }).pedido.id)
    expect(srv.aplicadas.size).toBe(1)
    expect(await db.pedidos_venta.count()).toBe(1)
  })

  it('[P1] si el usuario cambia el pedido entre intentos, es un intento nuevo (otro op_id)', async () => {
    respuestaOk()
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    srv.perderRespuesta = true
    crear()
    await screen.findByText(/puede que el pedido ya se haya creado/i)
    escribir('Notas', 'cambió algo')
    crear()
    await screen.findByText(/pedido creado/i)
    expect(srv.llamadas[1]![0]!.op_id).not.toBe(srv.llamadas[0]![0]!.op_id)
  })

  it('[P2] la fila local lleva `fecha` y los precios vigentes si hubo PRECIO_CAMBIO', async () => {
    respuestaOk({ advertencias: [{ codigo: 'PRECIO_CAMBIO', item: 0, articulo_id: 'a3', campo: 'precio_lista', precio_enviado: 6000, precio_actual: 6500 }] })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    crear()
    await screen.findByText(/pedido creado/i)
    const id = (enviado().pedido as { id: string }).id
    const fila = await db.pedidos_venta.get(id)
    expect(typeof fila?.['fecha']).toBe('string')
    expect((fila?.['items'] as Array<Record<string, number>>)[0]!['precio_lista']).toBe(6500)
  })

  it('[P2] un cliente nuevo queda también en el teléfono, con su rol', async () => {
    respuestaOk()
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente nuevo' }))
    escribir('Nombre del cliente', 'Tienda Esperanza')
    escribir('Teléfono del cliente', '300 123 4567')
    fireEvent.click(screen.getByRole('checkbox', { name: /autoriza.*datos/i }))
    await agregar('Panela en bloque')
    crear()
    await screen.findByText(/pedido creado/i)
    const id = (enviado().cliente_nuevo as { id: string }).id
    expect(await db.terceros.get(id)).toMatchObject({ nombre: 'Tienda Esperanza', roles: ['cliente'] })
  })

  it('[P2] elegir cliente no borra la dirección que ya se escribió; solo precarga lo vacío', async () => {
    montar()
    await screen.findByLabelText('Dirección de entrega')
    escribir('Dirección de entrega', 'Cra 9 # 1-1 (dictada)')
    await elegirCliente('plaza', /Cafetería La Plaza/)
    expect(screen.getByLabelText('Dirección de entrega')).toHaveValue('Cra 9 # 1-1 (dictada)')
    expect(screen.getByLabelText('Municipio de entrega')).toHaveValue('Zarzal') // estaba vacío: se precarga
  })

  it('[P3] «Quitar» limpia los errores por línea (no quedan en otra línea) y el error de ítems recibe el foco', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    crear()
    expect(await screen.findByText(/agrega al menos un artículo/i)).toHaveFocus()
    await agregar('Panela en bloque')
    await agregar('Café Villa Luz 250 g')
    escribir('Cantidad 1', 'abc')
    crear()
    expect(await screen.findByText(/cantidad debe ser mayor que cero/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar artículo 1' }))
    expect(screen.queryByText(/cantidad debe ser mayor que cero/i)).toBeNull()
  })

  it('[P3] si el cliente elegido desaparece (pull en segundo plano), no se envía con su id viejo', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    await db.terceros.update('c2', { deleted_at: '2026-12-02T10:00:00Z' })
    await screen.findByLabelText('Buscar cliente')
    crear()
    expect(await screen.findByText(/ese cliente ya no está disponible/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('[P3] el escalón por cantidad se ve al subir la cantidad desde la pantalla', async () => {
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Café Villa Luz 250 g')
    expect(within(screen.getByRole('group', { name: 'Artículo 1' })).getByText(/20\.000/)).toBeInTheDocument()
    await agregar('Café Villa Luz 250 g') // cantidad 2: «Llévate 2»
    expect(within(screen.getByRole('group', { name: 'Artículo 1' })).getByText(/19\.000/)).toBeInTheDocument()
  })

  it('[P3] cantidad con miles o con coma desde la pantalla', async () => {
    respuestaOk()
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    escribir('Cantidad 1', '1.500')
    crear()
    await screen.findByText(/pedido creado/i)
    expect(enviado().items[0]!['cantidad']).toBe(1500)
  })

  it('[P3] resultado sin `pedido_id`: igual dice «Pedido creado» y no rompe', async () => {
    srv.manejadores['pedido_venta.crear'] = () => ({ status: 'ok', resultado: {} })
    montar()
    await elegirCliente('sol', /Tienda Sol/)
    await agregar('Panela en bloque')
    crear()
    expect(await screen.findByText(/pedido creado/i)).toBeInTheDocument()
    expect(await db.pedidos_venta.count()).toBe(0)
  })

  it('[P3] duplicado: si al decidir se cae la red o el servidor rechaza, lo dice y se puede volver al pedido sin perder nada', async () => {
    srv.manejadores['pedido_venta.crear'] = (op) => {
      const d = op.datos as { cliente_nuevo?: { resolucion?: unknown } }
      return d.cliente_nuevo?.resolucion
        ? { status: 'error', error: { codigo: 'E_DUPLICADO', mensaje: 'Ese documento ya existe' } }
        : { status: 'revision', resultado: { candidatos: [{ id: 'c2', nombre: 'Tienda Sol' }] } }
    }
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente nuevo' }))
    escribir('Nombre del cliente', 'Tienda Esperanza')
    escribir('Teléfono del cliente', '300 123 4567')
    fireEvent.click(screen.getByRole('checkbox', { name: /autoriza.*datos/i }))
    await agregar('Panela en bloque')
    crear()
    const crearIgual = await screen.findByRole('button', { name: 'Crear de todos modos' })
    srv.caido = true
    fireEvent.click(crearIgual)
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    srv.caido = false
    fireEvent.click(screen.getByRole('button', { name: 'Crear de todos modos' }))
    expect(await screen.findByText(/ese documento ya existe/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Volver al pedido' }))
    expect(await screen.findByLabelText('Nombre del cliente')).toHaveValue('Tienda Esperanza')
    expect(screen.getByLabelText('Cantidad 1')).toHaveValue('1')
  })
})

describe('rutas de ventas', () => {
  it('/ventas/nuevo es la pantalla real (ya no «llega pronto»)', async () => {
    const servicio = crearPendientesService({ db, api: srv })
    const escritor = crearEscritor({ db, api: srv, enLinea: () => enLinea })
    render(
      <AuthProvider servicio={servicioFalso()}>
        <CatalogoProvider db={db} api={apiCatalogo} refrescar={refrescar}>
          <PendientesProvider db={db} servicio={servicio} escritor={escritor}>
            <MemoryRouter initialEntries={['/ventas/nuevo']}>
              <AppRoutes />
            </MemoryRouter>
          </PendientesProvider>
        </CatalogoProvider>
      </AuthProvider>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Nuevo pedido' })).toBeInTheDocument()
    expect(screen.queryByText(/llega pronto/i)).toBeNull()
    expect(screen.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/ventas')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear pedido' })).toBeInTheDocument())
  })
})
