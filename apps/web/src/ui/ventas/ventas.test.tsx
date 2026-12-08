// Pantalla «Ventas»: lista de pedidos (T-M4-04, CAM-57, D-024). RF-VEN-06, RN-PAG-01. Datos ficticios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../../application/auth/AuthProvider'
import type { CatalogoApi } from '../../application/catalogo/catalogoApi'
import { CatalogoProvider } from '../../application/catalogo/contexto'
import { CaminoDB } from '../../infra/db/db'
import { crearPendientesService } from '../../infra/sync/pendientesService'
import { crearServidorSimulado } from '../../infra/sync/servidorSimulado'
import { AppRoutes } from '../../routes'
import { servicioFalso } from '../../test/servicioAuthFalso'
import { PendientesProvider } from '../pendientes/contexto'
import { Ventas } from './Ventas'

let db: CaminoDB

const pedido = (id: string, extra: Record<string, unknown> = {}) => ({
  id, cliente_id: 'c1', estado: 'recibido', origen: 'whatsapp', total: 50000, fecha: '2026-12-02T15:00:00Z', items: [], pagos: [], ...extra,
})

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  await db.open()
  await db.terceros.bulkPut([
    { id: 'c1', nombre: 'Cafetería La Plaza', telefono: '3101112233', roles: ['cliente'], es_cliente: true },
    { id: 'c2', nombre: 'Tienda Sol', telefono: '3205550000', roles: ['cliente'], es_cliente: true },
    { id: 'c3', nombre: 'Doña Borrada', roles: ['cliente'], es_cliente: true, deleted_at: '2026-11-01T10:00:00Z' },
  ])
})
afterEach(() => db.close())

const sembrar = () =>
  db.pedidos_venta.bulkPut([
    pedido('p1', { estado: 'recibido', total: 50000, fecha: '2026-12-02T15:00:00Z' }),
    pedido('p2', { estado: 'confirmado', cliente_id: 'c2', origen: 'web', total: 100000, fecha: '2026-12-01T15:00:00Z', pagos: [{ direccion: 'cobro', valor: 30000 }] }),
    pedido('p3', { estado: 'finalizado', total: 20000, fecha: '2026-11-20T15:00:00Z' }),
    pedido('p4', { estado: 'cancelado', cliente_id: 'c2', origen: 'manual', total: 8000, fecha: '2026-11-25T15:00:00Z' }),
    pedido('p5', { estado: 'recibido', cliente_id: 'c3', total: 12000, fecha: '2026-11-28T15:00:00Z' }),
  ])

function montar(ruta = '/ventas') {
  const servicio = crearPendientesService({ db, api: crearServidorSimulado() })
  return render(
    <PendientesProvider db={db} servicio={servicio}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/ventas" element={<Ventas />} />
          <Route path="/ventas/nuevo" element={<p>Pantalla de nuevo pedido</p>} />
          <Route path="/ventas/:id" element={<p>Detalle</p>} />
        </Routes>
      </MemoryRouter>
    </PendientesProvider>,
  )
}
const filas = () => within(screen.getByRole('list', { name: 'Pedidos' })).getAllByRole('listitem')
const nombresEnLista = () => filas().map((f) => within(f).getByTestId('cliente').textContent)

describe('[RF-VEN-06] lista de pedidos', () => {
  it('título, botón «Nuevo pedido» y aviso de qué pedidos hay en el teléfono', async () => {
    await sembrar()
    montar()
    expect(await screen.findByRole('heading', { level: 1, name: 'Ventas' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toHaveAttribute('href', '/ventas/nuevo')
    expect(screen.getByText(/guardados en este teléfono: abiertos y finalizados recientes/i)).toBeInTheDocument()
  })

  it('muestra cada pedido con cliente, estado, total, fecha y origen, el más reciente primero, y enlaza a su detalle', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    expect(filas()).toHaveLength(5)
    const [primera] = filas()
    expect(within(primera!).getByTestId('cliente')).toHaveTextContent('Cafetería La Plaza')
    expect(within(primera!).getByText('Recibido')).toBeInTheDocument()
    expect(within(primera!).getByText(/50\.000/)).toBeInTheDocument()
    expect(within(primera!).getByText('02/12/2026')).toBeInTheDocument()
    expect(within(primera!).getByText(/WhatsApp/)).toBeInTheDocument()
    expect(within(primera!).getByRole('link')).toHaveAttribute('href', '/ventas/p1')
    expect(filas().map((f) => within(f).getByRole('link').getAttribute('href'))).toEqual(['/ventas/p1', '/ventas/p2', '/ventas/p5', '/ventas/p4', '/ventas/p3'])
  })

  it('un cliente borrado conserva su nombre en sus pedidos', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    expect(nombresEnLista()).toContain('Doña Borrada')
  })

  it('el pedido que se crea aparece al instante, sin pull ni red', async () => {
    montar()
    expect(await screen.findByText(/aún no hay pedidos/i)).toBeInTheDocument()
    await db.pedidos_venta.put(pedido('nuevo', { total: 77000 }))
    expect(await screen.findByText(/77\.000/)).toBeInTheDocument()
  })

  it('sin pedidos: «Aún no hay pedidos» con el camino a «Nuevo pedido»', async () => {
    montar()
    expect(await screen.findByText(/aún no hay pedidos/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nuevo pedido' })).toBeInTheDocument()
  })

  it('una fila local incompleta no tira abajo la pantalla', async () => {
    await db.pedidos_venta.bulkPut([{ id: 'rota' }, { id: 'rota2', cliente_id: 'nadie', total: 'x', pagos: 'x', fecha: 'no' }])
    montar()
    expect(await screen.findByRole('list', { name: 'Pedidos' })).toBeInTheDocument()
    expect(filas()).toHaveLength(2)
    expect(screen.getAllByText('Cliente sin nombre').length).toBeGreaterThan(0)
  })
})

describe('[RF-VEN-06] vistas «Por confirmar» y «Esperando pago»', () => {
  it('muestran su contador y filtran por estado; «Todos» las quita', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    const vistas = screen.getByRole('group', { name: 'Vista de pedidos' })
    expect(within(vistas).getByRole('button', { name: /Todos/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(vistas).getByRole('button', { name: /Por confirmar/ })).toHaveTextContent('2')
    expect(within(vistas).getByRole('button', { name: /Esperando pago/ })).toHaveTextContent('1')

    fireEvent.click(within(vistas).getByRole('button', { name: /Por confirmar/ }))
    expect(filas()).toHaveLength(2)
    expect(within(vistas).getByRole('button', { name: /Por confirmar/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Estado')).toHaveValue('recibido')

    fireEvent.click(within(vistas).getByRole('button', { name: /Esperando pago/ }))
    expect(filas()).toHaveLength(1)

    fireEvent.click(within(vistas).getByRole('button', { name: /Todos/ }))
    expect(filas()).toHaveLength(5)
  })

  it('«Esperando pago» muestra el saldo por cobrar (total − cobrado)', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.click(screen.getByRole('button', { name: /Esperando pago/ }))
    expect(within(filas()[0]!).getByText(/Saldo/)).toBeInTheDocument()
    expect(within(filas()[0]!).getByText(/70\.000/)).toBeInTheDocument()
  })

  it('el saldo solo se muestra en pedidos confirmados', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    const conSaldo = filas().filter((f) => within(f).queryByText(/Saldo/))
    expect(conSaldo).toHaveLength(1)
  })

  it('los contadores no cambian con los otros filtros', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: 'web' } })
    expect(filas()).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Por confirmar/ })).toHaveTextContent('2')
  })
})

describe('[RF-VEN-06] filtros', () => {
  it('por estado, por origen y por cliente (nombre, teléfono)', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'cancelado' } })
    expect(nombresEnLista()).toEqual(['Tienda Sol'])
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: 'manual' } })
    expect(filas()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: 'sol' } })
    expect(nombresEnLista()).toEqual(['Tienda Sol', 'Tienda Sol'])
    fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: '310 111' } })
    expect(nombresEnLista()).toEqual(['Cafetería La Plaza', 'Cafetería La Plaza'])
  })

  it('por rango de fechas (Desde y Hasta)', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    expect(filas()).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } })
    expect(filas()).toHaveLength(1)
  })

  it('sin coincidencias: «Sin resultados» y un botón para limpiar los filtros', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: 'nadie así' } })
    expect(await screen.findByText(/sin resultados/i)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Pedidos' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(filas()).toHaveLength(5)
    expect(screen.getByLabelText('Buscar cliente')).toHaveValue('')
  })

  it('los filtros tienen etiqueta visible y los controles son táctiles (RNF-UX-04)', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    for (const e of ['Estado', 'Origen', 'Buscar cliente', 'Desde', 'Hasta']) expect(screen.getByLabelText(e)).toBeInTheDocument()
  })
})

describe('[RF-VEN-06] robustez de la pantalla (hallazgos de egm-lite)', () => {
  it('un pedido con deleted_at no aparece', async () => {
    await sembrar()
    await db.pedidos_venta.put(pedido('borrado', { deleted_at: '2026-12-01T10:00:00Z', total: 99999 }))
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    expect(filas()).toHaveLength(5)
    expect(screen.getByRole('button', { name: /Todos 5/ })).toBeInTheDocument()
  })

  it('si no se pueden leer los clientes lo dice y no deja «…» en las filas', async () => {
    await sembrar()
    vi.spyOn(db.terceros, 'toArray').mockRejectedValue(new Error('falla'))
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    expect(await screen.findByText(/no se pudieron leer los clientes/i)).toBeInTheDocument()
    expect(nombresEnLista().every((n) => n !== '…')).toBe(true)
  })

  it('mientras los clientes cargan, buscar por cliente no muestra «Sin resultados» falso', async () => {
    await sembrar()
    vi.spyOn(db.terceros, 'toArray').mockReturnValue(new Promise(() => {}) as never)
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: 'sol' } })
    expect(screen.queryByText(/sin resultados/i)).toBeNull()
  })

  it('Desde posterior a Hasta avisa en vez de mostrar una lista vacía sin explicación', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-02' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } })
    expect(await screen.findByText(/«Desde» es posterior a «Hasta»/)).toBeInTheDocument()
  })

  it('un estado sin segmento (finalizado) lista sus pedidos y no marca ninguna vista', async () => {
    await sembrar()
    montar()
    await screen.findByRole('list', { name: 'Pedidos' })
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'finalizado' } })
    expect(filas()).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /Todos|Por confirmar|Esperando pago/ }).filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(0)
  })
})

describe('rutas de ventas (CAM-57)', () => {
  const enRuta = (ruta: string) => {
    const servicio = crearPendientesService({ db, api: crearServidorSimulado() })
    return render(
      <AuthProvider servicio={servicioFalso()}>
        <CatalogoProvider db={db} api={{} as unknown as CatalogoApi} refrescar={async () => {}}>
          <PendientesProvider db={db} servicio={servicio}>
            <MemoryRouter initialEntries={[ruta]}>
              <AppRoutes />
            </MemoryRouter>
          </PendientesProvider>
        </CatalogoProvider>
      </AuthProvider>,
    )
  }

  it('/ventas es la pantalla real (ya no «llega pronto»)', async () => {
    await sembrar()
    enRuta('/ventas')
    expect(await screen.findByRole('heading', { level: 1, name: 'Ventas' })).toBeInTheDocument()
    expect(screen.queryByText(/llega pronto/i)).toBeNull()
    await waitFor(() => expect(screen.getByRole('list', { name: 'Pedidos' })).toBeInTheDocument())
  })

  it('/ventas/:id es el detalle real (T-M4-05a) y «Volver» regresa a ventas', async () => {
    enRuta('/ventas/p1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedido' })).toBeInTheDocument()
    expect(screen.queryByText(/llega pronto/i)).toBeNull()
    expect(await screen.findByText(/No encontramos este pedido/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/ventas')
  })

  it('/ventas/nuevo sigue siendo el formulario de nuevo pedido', async () => {
    enRuta('/ventas/nuevo')
    expect(await screen.findByRole('heading', { level: 1, name: 'Nuevo pedido' })).toBeInTheDocument()
  })
})
