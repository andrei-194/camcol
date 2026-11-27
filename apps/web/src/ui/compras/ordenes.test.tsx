// Lista y detalle de compras (T-M5-02, CAM-62): recibir (parcial), pagar y cancelar, con y sin conexión. RF-COM-03/05/08,
// RN-COM-01/02/03, D-009, D-018, [E8]. Datos ficticios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../../application/auth/AuthProvider'
import type { CatalogoApi } from '../../application/catalogo/catalogoApi'
import { CatalogoProvider } from '../../application/catalogo/contexto'
import { CaminoDB, type Fila } from '../../infra/db/db'
import { crearPendientesService } from '../../infra/sync/pendientesService'
import { crearServidorSimulado, type ServidorSimulado } from '../../infra/sync/servidorSimulado'
import { crearEscritor } from '../../infra/sync/writer'
import { AppRoutes } from '../../routes'
import { servicioFalso } from '../../test/servicioAuthFalso'
import { PendientesProvider } from '../pendientes/contexto'
import { CompraDetalle } from './CompraDetalle'
import { Compras } from './Compras'

let db: CaminoDB
let srv: ServidorSimulado
let enLinea = true

const orden = (extra: Record<string, unknown> = {}): Fila => ({
  id: 'oc1',
  proveedor_id: 'p1',
  modalidad: 'encargo',
  estado: 'pedida',
  fecha: '2026-11-18T15:00:00Z',
  fecha_esperada: '2026-11-25',
  total: 700000,
  items: [
    { id: 'i1', orden_id: 'oc1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 0 },
    { id: 'i2', orden_id: 'oc1', articulo_id: 'a2', cantidad: 10, costo_unitario: 10000, cantidad_recibida: 0 },
  ],
  recepciones: [],
  pagos: [],
  ...extra,
})

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  srv = crearServidorSimulado()
  enLinea = true
  await db.open()
  await db.productos.put({ id: 'pr1', nombre: 'Café Jardín', activo: true })
  await db.articulos.bulkPut([
    { id: 'a1', producto_id: 'pr1', nombre: 'Café pergamino 5 lb', unidad_inventario: 'und', controla_vencimiento: false, activo: true },
    { id: 'a2', producto_id: 'pr1', nombre: 'Crema de cacao, naranja', unidad_inventario: 'und', controla_vencimiento: true, activo: true },
  ])
  await db.terceros.bulkPut([
    { id: 'p1', nombre: 'Finca La Tulia', roles: ['proveedor'], es_proveedor: true },
    { id: 'p2', nombre: 'Cacao de Bolívar', roles: ['proveedor'], es_proveedor: true },
  ])
})
afterEach(() => db.close())

const apiCatalogo = {} as unknown as CatalogoApi

function montar(ruta: string) {
  const servicio = crearPendientesService({ db, api: srv })
  const escritor = crearEscritor({ db, api: srv, enLinea: () => enLinea })
  return render(
    <CatalogoProvider db={db} api={apiCatalogo} refrescar={async () => {}}>
      <PendientesProvider db={db} servicio={servicio} escritor={escritor}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/compras" element={<Compras />} />
            <Route path="/compras/nueva" element={<p>Pantalla de nueva compra</p>} />
            <Route path="/compras/:id" element={<CompraDetalle />} />
            <Route path="/pendientes" element={<p>Pantalla de pendientes</p>} />
          </Routes>
        </MemoryRouter>
      </PendientesProvider>
    </CatalogoProvider>,
  )
}

const escribir = (etiqueta: RegExp | string, valor: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
const boton = (nombre: RegExp | string) => screen.getByRole('button', { name: nombre })

describe('[RF-COM-03] lista de compras', () => {
  it('sin compras: aviso y camino a «Nueva compra»', async () => {
    montar('/compras')
    expect(await screen.findByText(/aún no hay compras/i)).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Nueva compra' })).toHaveAttribute('href', '/compras/nueva')
  })

  it('la más reciente primero, con proveedor, estado, total y saldo; cada fila abre su detalle', async () => {
    await db.ordenes_compra.bulkPut([
      orden({ id: 'vieja', fecha: '2026-11-10T00:00:00Z', proveedor_id: 'p2', estado: 'recibida', total: 90000, pagos: [{ id: 'g', valor: 90000, direccion: 'pago' }] }),
      orden({ id: 'reciente', pagos: [{ id: 'g2', valor: 200000, direccion: 'pago' }] }),
    ])
    montar('/compras')
    const lista = await screen.findByRole('list', { name: 'Compras' })
    const filas = within(lista).getAllByRole('listitem')
    expect(filas).toHaveLength(2)
    expect(within(filas[0]!).getByText('Finca La Tulia')).toBeInTheDocument()
    expect(within(filas[0]!).getByText('Pedida')).toBeInTheDocument()
    expect(within(filas[0]!).getByText(/saldo/i)).toBeInTheDocument()
    expect(within(filas[0]!).getByRole('link')).toHaveAttribute('href', '/compras/reciente')
    expect(within(filas[1]!).getByText('Cacao de Bolívar')).toBeInTheDocument()
    expect(within(filas[1]!).getByText('Recibida')).toBeInTheDocument()
    expect(within(filas[1]!).queryByText(/saldo/i)).toBeNull() // pagada del todo
  })

  it('una compra con operaciones sin subir se marca ⏳', async () => {
    await db.ordenes_compra.put(orden())
    await db.outbox.put({ op_id: 'o1', tipo: 'orden_compra.pagar', datos: { orden_id: 'oc1', pagos: [{ id: 'g', medio: 'efectivo', valor: 1000 }] }, estado: 'pendiente', created_at: '2026-11-20T10:00:00Z' })
    montar('/compras')
    expect(await screen.findByText(/sin subir/i)).toBeInTheDocument()
  })
})

describe('[RF-COM-03][E8] detalle de la compra', () => {
  it('muestra proveedor, estado, total, saldo, lo recibido por artículo y lo que falta', async () => {
    await db.ordenes_compra.put(
      orden({
        estado: 'recibida_parcial',
        items: [{ id: 'i1', orden_id: 'oc1', articulo_id: 'a1', cantidad: 20, costo_unitario: 30000, cantidad_recibida: 8 }],
        recepciones: [{ id: 'r1', fecha: '2026-11-19T00:00:00Z', items: [] }],
        pagos: [{ id: 'g1', medio: 'nequi', valor: 100000, direccion: 'pago', fecha: '2026-11-18T00:00:00Z' }],
        total: 600000,
      }),
    )
    montar('/compras/oc1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Compra' })).toBeInTheDocument()
    expect(await screen.findByText('Finca La Tulia')).toBeInTheDocument()
    expect(screen.getByText('Recibida a medias')).toBeInTheDocument()
    const art = screen.getByRole('list', { name: 'Artículos' })
    expect(within(art).getByText('Café pergamino 5 lb')).toBeInTheDocument()
    expect(within(art).getByText(/recibido 8 de 20/i)).toBeInTheDocument()
    expect(within(art).getByText(/faltan 12/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Saldo por pagar').querySelector('data[value="500000"]')).not.toBeNull()
    expect(within(screen.getByRole('list', { name: 'Pagos' })).getByText(/nequi/i)).toBeInTheDocument()
  })

  it('una compra que no existe: aviso y camino de vuelta', async () => {
    montar('/compras/nada')
    expect(await screen.findByText(/no encontramos esta compra/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/compras')
  })

  it('ofrece recibir, pagar y cancelar en un encargo pedido; solo uno de los paneles abierto a la vez', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
    expect(screen.getByRole('button', { name: 'Registrar recepción' })).toBeInTheDocument()
    fireEvent.click(boton('Registrar pago'))
    expect(screen.queryByRole('button', { name: 'Registrar recepción' })).toBeNull()
    expect(screen.getByLabelText('Valor del pago')).toBeInTheDocument()
    expect(boton('Cancelar compra')).toBeInTheDocument()
  })

  it('[RN-COM-03] con recepciones no se ofrece cancelar; cancelada y apertura no ofrecen nada', async () => {
    await db.ordenes_compra.bulkPut([
      orden({ id: 'con-rec', estado: 'recibida_parcial', recepciones: [{ id: 'r', items: [] }] }),
      orden({ id: 'cancelada', estado: 'cancelada' }),
      orden({ id: 'apertura', modalidad: 'apertura', estado: 'recibida' }),
    ])
    const a = montar('/compras/con-rec')
    await screen.findByText('Finca La Tulia')
    expect(screen.queryByRole('button', { name: 'Cancelar compra' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Recibir mercancía' })).toBeInTheDocument()
    a.unmount()
    const b = montar('/compras/cancelada')
    await screen.findByText('Cancelada')
    expect(screen.queryByRole('button', { name: /Recibir|Registrar pago|Cancelar compra/ })).toBeNull()
    b.unmount()
    montar('/compras/apertura')
    await screen.findByText('Recibida')
    expect(screen.queryByRole('button', { name: /Recibir|Registrar pago|Cancelar compra/ })).toBeNull()
  })
})

describe('[RF-COM-03][RN-COM-01][RN-COM-02][E8] recibir', () => {
  const abrir = async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
  }

  it('con conexión: envía orden_compra.recibir con lo escrito, deja la orden recibida a medias y se ve en pantalla', async () => {
    await abrir()
    escribir('Cantidad recibida: Café pergamino 5 lb', '8')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/recepción registrada/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(1)
    const o = srv.llamadas[0]![0]!
    expect(o.tipo).toBe('orden_compra.recibir')
    const d = o.datos as { orden_id: string; recepcion: { fecha: string; items: Array<Record<string, unknown>> } }
    expect(d.orden_id).toBe('oc1')
    expect(d.recepcion.items).toEqual([expect.objectContaining({ orden_item_id: 'i1', cantidad: 8 })])
    expect(d.recepcion.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await waitFor(() => expect(screen.getByText('Recibida a medias')).toBeInTheDocument())
    expect(within(screen.getByRole('list', { name: 'Artículos' })).getByText(/faltan 12/i)).toBeInTheDocument()
    expect((await db.ordenes_compra.get('oc1'))!['estado']).toBe('recibida_parcial')
    expect(await db.outbox.count()).toBe(0)
  })

  it('[E8] recibir más de lo que falta se frena en pantalla y no envía nada', async () => {
    await abrir()
    escribir('Cantidad recibida: Café pergamino 5 lb', '21')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/solo faltan 20/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('sin escribir ninguna cantidad no envía nada y lo dice', async () => {
    await abrir()
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/al menos un artículo/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('[RN-COM-02] el artículo que vence exige la fecha y deja escribir el lote', async () => {
    await abrir()
    escribir('Cantidad recibida: Crema de cacao, naranja', '3')
    expect(screen.getByLabelText('Lote: Crema de cacao, naranja (opcional)')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Vencimiento: Café/)).toBeNull()
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText('Escribe la fecha de vencimiento.')).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
    escribir('Vencimiento: Crema de cacao, naranja', '2027-01-31')
    escribir('Lote: Crema de cacao, naranja (opcional)', 'L-7')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/recepción registrada/i)).toBeInTheDocument()
    const d = srv.llamadas[0]![0]!.datos as { recepcion: { items: Array<Record<string, unknown>> } }
    expect(d.recepcion.items[0]).toMatchObject({ orden_item_id: 'i2', cantidad: 3, lote_codigo: 'L-7', fecha_vencimiento: '2027-01-31' })
  })

  it('[D-009] sin conexión: queda en Pendientes, la pantalla ya cuenta lo recibido y no ofrece cancelar', async () => {
    await abrir()
    enLinea = false
    escribir('Cantidad recibida: Café pergamino 5 lb', '8')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/guardada en este teléfono/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
    const ops = await db.outbox.toArray()
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ tipo: 'orden_compra.recibir', estado: 'pendiente' })
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Artículos' })).getByText(/faltan 12/i)).toBeInTheDocument())
    expect(screen.getByText(/sin subir/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar compra' })).toBeNull()
    expect((await db.ordenes_compra.get('oc1'))!['estado']).toBe('pedida') // la fila del servidor no se toca
  })

  it('el servidor rechaza (p. ej. sobre-recepción desde otro teléfono): se muestra el mensaje y no se encola', async () => {
    await abrir()
    srv.manejadores['orden_compra.recibir'] = () => ({ status: 'error', error: { codigo: 'E_SOBRE_RECEPCION', mensaje: 'Se recibiría más de lo pedido' } })
    escribir('Cantidad recibida: Café pergamino 5 lb', '8')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/se recibiría más de lo pedido/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(0)
  })
})

describe('[RF-COM-05] pagar', () => {
  const abrir = async (extra: Record<string, unknown> = {}) => {
    await db.ordenes_compra.put(orden(extra))
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Registrar pago'))
  }

  it('sugiere el saldo; un pago parcial envía orden_compra.pagar y deja saldo', async () => {
    await abrir()
    expect((screen.getByLabelText('Valor del pago') as HTMLInputElement).value).toBe('700.000')
    escribir('Valor del pago', '200.000')
    fireEvent.click(screen.getByRole('radio', { name: 'Nequi' }))
    fireEvent.click(boton('Guardar pago'))
    expect(await screen.findByText(/pago registrado/i)).toBeInTheDocument()
    const o = srv.llamadas[0]![0]!
    expect(o.tipo).toBe('orden_compra.pagar')
    const d = o.datos as { orden_id: string; pagos: Array<Record<string, unknown>> }
    expect(d.orden_id).toBe('oc1')
    expect(d.pagos).toEqual([expect.objectContaining({ medio: 'nequi', valor: 200000, fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })])
    await waitFor(() => expect(screen.getByLabelText('Saldo por pagar').querySelector('data[value="500000"]')).not.toBeNull())
  })

  it('pasarse del saldo se frena en pantalla y no envía nada', async () => {
    await abrir({ pagos: [{ id: 'g1', valor: 600000, direccion: 'pago' }] })
    escribir('Valor del pago', '100.001')
    fireEvent.click(boton('Guardar pago'))
    expect(await screen.findByText(/no puede superar el saldo/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
  })

  it('pagada del todo: no ofrece pagar', async () => {
    await db.ordenes_compra.put(orden({ pagos: [{ id: 'g1', valor: 700000, direccion: 'pago' }] }))
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).toBeNull()
  })

  it('[D-009] sin conexión: queda en Pendientes y el saldo ya lo descuenta', async () => {
    await abrir()
    enLinea = false
    escribir('Valor del pago', '100.000')
    fireEvent.click(boton('Guardar pago'))
    expect(await screen.findByText(/guardado en este teléfono/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
    expect((await db.outbox.toArray())[0]).toMatchObject({ tipo: 'orden_compra.pagar' })
    await waitFor(() => expect(screen.getByLabelText('Saldo por pagar').querySelector('data[value="600000"]')).not.toBeNull())
  })
})

describe('[RF-COM-08][RN-COM-03] cancelar', () => {
  const abrir = async (extra: Record<string, unknown> = {}) => {
    await db.ordenes_compra.put(orden(extra))
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Cancelar compra'))
  }

  it('exige el motivo y pide confirmar; con conexión envía orden_compra.cancelar y deja la orden cancelada', async () => {
    await abrir()
    fireEvent.click(boton('Confirmar cancelación'))
    expect(await screen.findByText(/escribe el motivo/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(0)
    escribir('Motivo de la cancelación', 'El campesino no entregó')
    fireEvent.click(boton('Confirmar cancelación'))
    expect(await screen.findByText(/compra cancelada/i)).toBeInTheDocument()
    expect(srv.llamadas[0]![0]).toMatchObject({ tipo: 'orden_compra.cancelar', datos: { orden_id: 'oc1', motivo: 'El campesino no entregó' } })
    await waitFor(() => expect(screen.getByText('Cancelada')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Recibir|Registrar pago|Cancelar compra/ })).toBeNull()
    expect((await db.ordenes_compra.get('oc1'))!['estado']).toBe('cancelada')
  })

  it('[D-018] si ya tiene pagos, avisa que cancelar no los devuelve', async () => {
    await abrir({ pagos: [{ id: 'g1', valor: 80000, direccion: 'pago' }] })
    expect(screen.getByText(/ya tiene \$\s?80\.000 pagados/i)).toBeInTheDocument()
    expect(screen.getByText(/no los devuelve/i)).toBeInTheDocument()
  })

  it('[D-009] sin conexión dice «Requiere conexión» y no guarda nada en Pendientes', async () => {
    await abrir()
    enLinea = false
    escribir('Motivo de la cancelación', 'No llegó')
    fireEvent.click(boton('Confirmar cancelación'))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(0)
    expect(srv.llamadas).toHaveLength(0)
    expect((await db.ordenes_compra.get('oc1'))!['estado']).toBe('pedida')
  })

  it('«No cancelar» cierra el panel sin enviar nada', async () => {
    await abrir()
    fireEvent.click(boton('No cancelar'))
    expect(screen.queryByLabelText('Motivo de la cancelación')).toBeNull()
    expect(srv.llamadas).toHaveLength(0)
  })
})

describe('revisión EGM de CAM-62', () => {
  afterEach(() => vi.restoreAllMocks())

  it('[1] una compra registrada sin señal y aún sin subir no ofrece acciones: pide subirla primero', async () => {
    await db.ordenes_compra.put(orden({ _pendiente: 'op-registrar' }))
    montar('/compras/oc1')
    expect(await screen.findByText(/sube primero esta compra/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Recibir|Registrar pago|Cancelar compra/ })).toBeNull()
  })

  it('[1] en la lista también se marca ⏳ (fila `_pendiente`)', async () => {
    await db.ordenes_compra.put(orden({ _pendiente: 'op-registrar' }))
    montar('/compras')
    expect(await screen.findByText(/sin subir/i)).toBeInTheDocument()
  })

  it('[2] aplicar en línea suma a la fila actual de Dexie: lo que llegó de un pull mientras tanto no se pierde', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
    // Mientras el servidor responde, llega un pull con un pago de otro socio.
    srv.manejadores['orden_compra.recibir'] = () => {
      void db.ordenes_compra.update('oc1', { pagos: [{ id: 'g-otro', valor: 50000, direccion: 'pago' }], nota_del_pull: 'sí' })
      return { status: 'ok', resultado: { id: 'x' } }
    }
    escribir('Cantidad recibida: Café pergamino 5 lb', '8')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/recepción registrada/i)).toBeInTheDocument()
    const fila = (await db.ordenes_compra.get('oc1'))!
    expect(fila['nota_del_pull']).toBe('sí')
    expect(fila['pagos']).toHaveLength(1)
    expect(fila['recepciones']).toHaveLength(1)
    expect((fila['items'] as Fila[])[0]!['cantidad_recibida']).toBe(8)
  })

  it('[2] si no se puede actualizar la fila local, lo dice y pide actualizar (no queda un «registrado» engañoso)', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Registrar pago'))
    vi.spyOn(db.ordenes_compra, 'get').mockRejectedValueOnce(new Error('IndexedDB no disponible'))
    escribir('Valor del pago', '100.000')
    fireEvent.click(boton('Guardar pago'))
    expect(await screen.findByText(/el servidor lo aceptó/i)).toBeInTheDocument()
    expect(screen.getByText(/actualizar/i)).toBeInTheDocument()
    expect(srv.llamadas).toHaveLength(1) // ya se había enviado: no se reenvía solo
  })

  it('[3] una línea que se agota con el panel abierto no deja un error invisible', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
    escribir('Cantidad recibida: Café pergamino 5 lb', '5')
    escribir('Cantidad recibida: Crema de cacao, naranja', '2')
    escribir('Vencimiento: Crema de cacao, naranja', '2027-01-31')
    // Mientras tanto, otra recepción sin subir agota el café: su línea desaparece del panel.
    await db.outbox.put({ op_id: 'o9', tipo: 'orden_compra.recibir', datos: { orden_id: 'oc1', recepcion: { id: 'r9', items: [{ orden_item_id: 'i1', cantidad: 20 }] } }, estado: 'pendiente', created_at: '2026-11-20T10:00:00Z' })
    await waitFor(() => expect(screen.queryByLabelText('Cantidad recibida: Café pergamino 5 lb')).toBeNull())
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/recepción registrada/i)).toBeInTheDocument()
    const d = srv.llamadas[0]![0]!.datos as { recepcion: { items: Array<Record<string, unknown>> } }
    expect(d.recepcion.items.map((i) => i['orden_item_id'])).toEqual(['i2'])
  })

  it('[4] el rechazo del servidor sale dentro del formulario, junto al botón, no arriba de la pantalla', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Registrar pago'))
    srv.manejadores['orden_compra.pagar'] = () => ({ status: 'error', error: { codigo: 'E_PAGO', mensaje: 'Los pagos superan el total' } })
    fireEvent.click(boton('Guardar pago'))
    const formulario = screen.getByRole('form', { name: 'Pago' })
    expect(await within(formulario).findByText(/los pagos superan el total/i)).toBeInTheDocument()
  })

  it('[6] mientras no se leen los proveedores no dice «Proveedor sin nombre»', async () => {
    await db.ordenes_compra.put(orden())
    vi.spyOn(db.terceros, 'toArray').mockRejectedValue(new Error('IndexedDB no disponible'))
    montar('/compras')
    await screen.findByRole('list', { name: 'Compras' })
    expect(screen.queryByText('Proveedor sin nombre')).toBeNull()
  })

  it('[7] con la sesión vencida (401) guarda la recepción en el teléfono y lo dice', async () => {
    await db.ordenes_compra.put(orden())
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
    srv.forzar.push({ clase: 'no_aplicado', http: 401, mensaje: 'JWT expired' })
    escribir('Cantidad recibida: Café pergamino 5 lb', '8')
    fireEvent.click(boton('Registrar recepción'))
    expect(await screen.findByText(/tu sesión venció/i)).toBeInTheDocument()
    expect(await db.outbox.count()).toBe(1)
  })

  it('[8] si no se puede leer el catálogo, el panel de recibir avisa que el vencimiento no se comprueba aquí', async () => {
    await db.ordenes_compra.put(orden())
    vi.spyOn(db.articulos, 'toArray').mockRejectedValue(new Error('IndexedDB no disponible'))
    montar('/compras/oc1')
    await screen.findByText('Finca La Tulia')
    fireEvent.click(boton('Recibir mercancía'))
    expect(await screen.findByText(/no se pudo leer el catálogo/i)).toBeInTheDocument()
  })
})

describe('rutas', () => {
  it('/compras y /compras/:id usan las pantallas reales, no «llega pronto»', async () => {
    await db.ordenes_compra.put(orden())
    const servicio = crearPendientesService({ db, api: srv })
    const escritor = crearEscritor({ db, api: srv, enLinea: () => enLinea })
    const enRuta = (ruta: string) =>
      render(
        <AuthProvider servicio={servicioFalso()}>
          <CatalogoProvider db={db} api={apiCatalogo} refrescar={async () => {}}>
            <PendientesProvider db={db} servicio={servicio} escritor={escritor}>
              <MemoryRouter initialEntries={[ruta]}>
                <AppRoutes />
              </MemoryRouter>
            </PendientesProvider>
          </CatalogoProvider>
        </AuthProvider>,
      )
    const { unmount } = enRuta('/compras')
    expect(await screen.findByRole('list', { name: 'Compras' })).toBeInTheDocument()
    expect(screen.queryByText(/llega pronto/i)).toBeNull()
    unmount()
    enRuta('/compras/oc1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Compra' })).toBeInTheDocument()
  })
})
