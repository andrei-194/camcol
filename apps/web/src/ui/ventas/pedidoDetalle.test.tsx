// Pantalla «Detalle del pedido» (T-M4-05a, CAM-58, D-026). RF-VEN-05/07/10, RN-VEN-01/02/04, RN-PAG-06, RNF-UX-03, [E11], D-009.
// Todo cambio es una op de T-M1-20 y solo con conexión. Datos ficticios.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { CatalogoApi } from '../../application/catalogo/catalogoApi'
import { CatalogoProvider } from '../../application/catalogo/contexto'
import { CaminoDB } from '../../infra/db/db'
import type { EventoPedido } from '../../infra/supabase/historial'
import { crearPendientesService } from '../../infra/sync/pendientesService'
import { crearServidorSimulado, type ServidorSimulado } from '../../infra/sync/servidorSimulado'
import { crearEscritor } from '../../infra/sync/writer'
import { PendientesProvider } from '../pendientes/contexto'
import { PedidoDetalle } from './PedidoDetalle'

let db: CaminoDB
let srv: ServidorSimulado
let refrescar: Mock<() => Promise<void>>
let historial: Mock<(id: string) => Promise<EventoPedido[]>>

const pedido = (extra: Record<string, unknown> = {}) => ({
  id: 'p1', cliente_id: 'c1', estado: 'recibido', origen: 'whatsapp', fecha: '2026-12-02T15:00:00Z',
  subtotal: 28000, descuento_valor: 0, impuestos: 0, envio_cobrado: 5000, envio_costo: 8000, total: 33000,
  entrega_tipo: 'transportadora', transportadora: 'Servientrega', guia: null, direccion_entrega: 'Calle 8 # 5-2', municipio_entrega: 'Zarzal',
  items: [{ id: 'i1', pedido_id: 'p1', articulo_id: 'a1', cantidad: 2, precio_lista: 14000, descuento_pct: 0, precio_unitario: 14000, tasa_impuesto: 0 }],
  pagos: [], ...extra,
})

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  srv = crearServidorSimulado()
  refrescar = vi.fn(async () => {})
  historial = vi.fn(async () => [{ id: 1, estado_anterior: null, estado_nuevo: 'recibido', motivo: null, creado_en: '2026-12-02T15:00:00Z' }])
  await db.open()
  await db.productos.put({ id: 'pr1', nombre: 'Café', activo: true })
  await db.articulos.bulkPut([
    { id: 'a1', producto_id: 'pr1', nombre: 'Café Villa Luz 250 g', unidad_inventario: 'und', activo: true, tasa_impuesto: 0 },
    { id: 'a2', producto_id: 'pr1', nombre: 'Panela en bloque', unidad_inventario: 'und', activo: true, tasa_impuesto: 0 },
    { id: 'a3', producto_id: 'pr1', nombre: 'Artículo retirado', unidad_inventario: 'und', activo: false, tasa_impuesto: 0 },
  ])
  await db.terceros.put({ id: 'c1', nombre: 'Cafetería La Plaza', roles: ['cliente'], es_cliente: true })
  await db.pedidos_venta.put(pedido())
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

function montar(id = 'p1') {
  const servicio = crearPendientesService({ db, api: srv })
  const escritor = crearEscritor({ db, api: srv, enLinea: () => true })
  return render(
    <CatalogoProvider db={db} api={{} as unknown as CatalogoApi} refrescar={refrescar}>
      <PendientesProvider db={db} servicio={servicio} escritor={escritor}>
        <MemoryRouter initialEntries={[`/ventas/${id}`]}>
          <Routes>
            <Route path="/ventas" element={<p>Pantalla de ventas</p>} />
            <Route path="/ventas/:id" element={<PedidoDetalle leerHistorial={historial} />} />
          </Routes>
        </MemoryRouter>
      </PendientesProvider>
    </CatalogoProvider>,
  )
}
const boton = (n: string | RegExp) => screen.getByRole('button', { name: n })
const escribir = (etiqueta: RegExp | string, valor: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
const enviadas = () => srv.llamadas.flat()
const estadoLocal = async () => (await db.pedidos_venta.get('p1'))?.['estado']
const sinRed = () => vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)

describe('[RF-VEN-07] contenido del detalle', () => {
  it('cliente, estado, total, ítems con su nombre, envío, cobros e historial', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'confirmado', pagos: [{ id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }] }))
    historial.mockResolvedValue([
      { id: 1, estado_anterior: null, estado_nuevo: 'recibido', motivo: null, creado_en: '2026-12-02T15:00:00Z' },
      { id: 2, estado_anterior: 'recibido', estado_nuevo: 'confirmado', motivo: null, creado_en: '2026-12-02T16:00:00Z' },
    ])
    montar()
    expect(await screen.findByText('Cafetería La Plaza')).toBeInTheDocument()
    expect(screen.getByText('Confirmado', { selector: 'span' })).toBeInTheDocument()
    expect(within(screen.getByLabelText('Total del pedido')).getByText(/33\.000/)).toBeInTheDocument()
    expect(within(screen.getByLabelText('Saldo por cobrar')).getByText(/23\.000/)).toBeInTheDocument()
    expect(screen.getByText(/2 × Café Villa Luz 250 g/)).toBeInTheDocument()
    expect(screen.getByText(/Transportadora: Servientrega/)).toBeInTheDocument()
    expect(screen.getByText(/Cobro · Nequi/)).toBeInTheDocument()
    expect(await screen.findByText('Recibido → Confirmado')).toBeInTheDocument()
  })

  it('[RN-PAG-06] cancelado con cobros: muestra «Por reembolsar» y no «Saldo por cobrar»', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'cancelado', pagos: [{ id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }] }))
    montar()
    const caja = await screen.findByLabelText('Por reembolsar')
    expect(within(caja).getByText(/10\.000/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Saldo por cobrar')).toBeNull()
  })

  it('sin conexión el historial avisa y el resto del detalle sigue', async () => {
    historial.mockRejectedValue(new Error('sin red'))
    montar()
    expect(await screen.findByText(/historial necesita conexión/i)).toBeInTheDocument()
    expect(screen.getByText('Cafetería La Plaza')).toBeInTheDocument()
  })

  it('pedido que no está en el teléfono: aviso claro', async () => {
    montar('no-existe')
    expect(await screen.findByText(/No encontramos este pedido/i)).toBeInTheDocument()
  })
})

describe('[RF-VEN-05][RF-VEN-10] acciones por estado', () => {
  it.each([
    ['recibido', ['Confirmar pedido', 'Registrar cobro', 'Editar ítems', 'Editar envío', 'Cancelar pedido'], ['Registrar devolución', 'Registrar cobro y finalizar', 'Finalizar pedido']],
    ['confirmado', ['Registrar cobro y finalizar', 'Registrar cobro', 'Editar ítems', 'Editar envío', 'Cancelar pedido'], ['Confirmar pedido', 'Registrar devolución', 'Finalizar pedido']],
    ['finalizado', ['Completar guía', 'Registrar devolución'], ['Confirmar pedido', 'Cancelar pedido', 'Editar ítems', 'Registrar cobro', 'Registrar cobro y finalizar', 'Finalizar pedido']],
    ['cancelado', [], ['Confirmar pedido', 'Cancelar pedido', 'Registrar devolución', 'Editar ítems', 'Editar envío', 'Completar guía', 'Registrar cobro', 'Registrar cobro y finalizar', 'Finalizar pedido']],
    ['devuelto', [], ['Confirmar pedido', 'Cancelar pedido', 'Registrar devolución', 'Editar ítems', 'Editar envío', 'Completar guía', 'Registrar cobro', 'Registrar cobro y finalizar', 'Finalizar pedido']],
  ])('%s', async (estado, hay, noHay) => {
    await db.pedidos_venta.put(pedido({ estado }))
    montar()
    await screen.findByText('Cafetería La Plaza')
    for (const n of hay) expect(screen.getByRole('button', { name: n })).toBeInTheDocument()
    for (const n of noHay) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })
})

describe('[RN-VEN-01] confirmar', () => {
  it('envía pedido_venta.cambiar_estado, deja el pedido confirmado en el teléfono y recarga el historial', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = (op) => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: (op.datos as { estado: string }).estado, total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    expect(await screen.findByText('Pedido confirmado.')).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ tipo: 'pedido_venta.cambiar_estado', datos: { pedido_id: 'p1', estado: 'confirmado' } })
    expect(await estadoLocal()).toBe('confirmado')
    expect(historial).toHaveBeenCalledTimes(2)
    expect(refrescar).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Confirmar pedido' })).toBeNull()
  })

  it('[D-009] sin conexión no envía nada y avisa que requiere conexión', async () => {
    sinRed()
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
    expect(await estadoLocal()).toBe('recibido')
  })

  it('un rechazo del servidor sale en lenguaje claro y no cambia el pedido', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'error', error: { codigo: 'E_ESTADO', mensaje: 'E_ESTADO: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    expect(await screen.findByText(/ya cambió de estado/i)).toBeInTheDocument()
    expect(await estadoLocal()).toBe('recibido')
  })
})

describe('[RN-VEN-02][RNF-UX-03][E11] cancelar y devolver exigen motivo', () => {
  it('cancelar: sin motivo no envía; con motivo envía y avisa lo cobrado', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'confirmado', pagos: [{ id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }] }))
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: 'cancelado', total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar pedido' }))
    expect(screen.getByText(/ya tiene \$\s?10\.000 cobrados/i)).toBeInTheDocument()
    fireEvent.click(boton('Confirmar cancelación'))
    expect(screen.getByText('Escribe el motivo.')).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
    escribir('Motivo de la cancelación', '  Ya no lo quiere ')
    fireEvent.click(boton('Confirmar cancelación'))
    expect(await screen.findByText('Pedido cancelado.')).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ datos: { pedido_id: 'p1', estado: 'cancelado', motivo: 'Ya no lo quiere' } })
    expect(await estadoLocal()).toBe('cancelado')
  })

  it('«No cancelar» cierra el panel sin enviar', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar pedido' }))
    fireEvent.click(boton('No cancelar'))
    expect(screen.queryByRole('form', { name: 'Cancelación' })).toBeNull()
    expect(enviadas()).toHaveLength(0)
  })

  it('devolver un finalizado: motivo obligatorio y envía estado devuelto', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'finalizado' }))
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: 'devuelto', total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar devolución' }))
    fireEvent.click(boton('Confirmar devolución'))
    expect(screen.getByText('Escribe el motivo.')).toBeInTheDocument()
    escribir('Motivo de la devolución', 'Llegó dañado')
    fireEvent.click(boton('Confirmar devolución'))
    expect(await screen.findByText('Devolución registrada.')).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ datos: { estado: 'devuelto', motivo: 'Llegó dañado' } })
  })
})

describe('[RF-VEN-05][RN-VEN-04] envío', () => {
  it('manda solo lo que cambió y deja el pedido con lo que contestó el servidor', async () => {
    srv.manejadores['pedido_venta.editar_envio'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', transportadora: 'Servientrega', guia: 'G-123', entrega_tipo: 'transportadora', envio_costo: 8000, envio_cobrado: 5000, total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar envío' }))
    fireEvent.click(boton('Guardar envío'))
    expect(screen.getByText('No hay cambios que guardar.')).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
    escribir('Número de guía', 'G-123')
    fireEvent.click(boton('Guardar envío'))
    expect(await screen.findByText('Envío guardado.')).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ tipo: 'pedido_venta.editar_envio', datos: { pedido_id: 'p1', guia: 'G-123' } })
    expect(Object.keys((enviadas()[0]!.datos as Record<string, unknown>))).toEqual(['pedido_id', 'guia'])
    expect(await screen.findByText(/Guía: G-123/)).toBeInTheDocument()
  })

  it('costo inválido se corrige antes de enviar', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar envío' }))
    escribir(/Costo del envío/, 'abc')
    fireEvent.click(boton('Guardar envío'))
    expect(screen.getByText('Escribe un valor en pesos, sin decimales.')).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('[RN-VEN-03] finalizado: «Completar guía» solo ofrece transportadora y guía', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'finalizado' }))
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Completar guía' }))
    expect(screen.getByLabelText('Número de guía')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Costo del envío/)).toBeNull()
    expect(screen.queryByLabelText('Tipo de entrega')).toBeNull()
  })

  it('[RN-PAG-01] E_TOTAL sale dentro del panel, junto al botón', async () => {
    srv.manejadores['pedido_venta.editar_envio'] = () => ({ status: 'error', error: { codigo: 'E_TOTAL', mensaje: 'E_TOTAL: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar envío' }))
    escribir(/Envío cobrado/, '0')
    fireEvent.click(boton('Guardar envío'))
    const panel = await screen.findByRole('form', { name: 'Envío' })
    expect(await within(panel).findByText(/por debajo de lo ya cobrado/i)).toBeInTheDocument()
  })
})

describe('[RF-VEN-10] editar ítems', () => {
  const abrirItems = async () => fireEvent.click(await screen.findByRole('button', { name: 'Editar ítems' }))

  it('cambiar la cantidad envía la lista completa con id y sin precios, y muestra el total del servidor', async () => {
    srv.manejadores['pedido_venta.editar_items'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', subtotal: 42000, impuestos: 0, total: 47000, item_ids: ['i1'], advertencias: [] } })
    montar()
    await abrirItems()
    escribir(/Cantidad de Café Villa Luz 250 g/, '3')
    fireEvent.click(boton('Guardar ítems'))
    expect(await screen.findByText(/Ítems guardados/)).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ tipo: 'pedido_venta.editar_items', datos: { pedido_id: 'p1', items: [{ id: 'i1', articulo_id: 'a1', cantidad: 3, descuento_pct: 0 }] } })
    expect(JSON.stringify(enviadas()[0]!.datos)).not.toMatch(/precio/)
    expect(within(await screen.findByLabelText('Total del pedido')).getByText(/47\.000/)).toBeInTheDocument()
  })

  it('agrega un artículo del catálogo y quita otro; no ofrece el que ya está', async () => {
    srv.manejadores['pedido_venta.editar_items'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', subtotal: 6000, impuestos: 0, total: 11000, item_ids: ['n1'], advertencias: [] } })
    montar()
    await abrirItems()
    const agregar = screen.getByLabelText('Agregar artículo')
    expect(within(agregar).queryByRole('option', { name: 'Café Villa Luz 250 g' })).toBeNull()
    fireEvent.change(agregar, { target: { value: 'a2' } })
    fireEvent.click(boton('Quitar Café Villa Luz 250 g'))
    fireEvent.click(boton('Guardar ítems'))
    await screen.findByText(/Ítems guardados/)
    const items = (enviadas()[0]!.datos as { items: Array<Record<string, unknown>> }).items
    expect(items).toEqual([{ articulo_id: 'a2', cantidad: 1, descuento_pct: 0 }])
  })

  it('sin ítems o con cantidad 0 no envía y explica', async () => {
    montar()
    await abrirItems()
    escribir(/Cantidad de Café Villa Luz 250 g/, '0')
    fireEvent.click(boton('Guardar ítems'))
    expect(screen.getByText('La cantidad debe ser mayor que cero.')).toBeInTheDocument()
    fireEvent.click(boton('Quitar Café Villa Luz 250 g'))
    fireEvent.click(boton('Guardar ítems'))
    expect(screen.getByText('El pedido necesita al menos un artículo.')).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('[RN-PAG-01] E_TOTAL en ítems sale en el panel y el pedido no cambia', async () => {
    srv.manejadores['pedido_venta.editar_items'] = () => ({ status: 'error', error: { codigo: 'E_TOTAL', mensaje: 'E_TOTAL: x' } })
    montar()
    await abrirItems()
    escribir(/Cantidad de Café Villa Luz 250 g/, '1')
    fireEvent.click(boton('Guardar ítems'))
    expect(await screen.findByText(/por debajo de lo ya cobrado/i)).toBeInTheDocument()
    await waitFor(async () => expect(((await db.pedidos_venta.get('p1'))?.['items'] as Array<Record<string, unknown>>)[0]?.['cantidad']).toBe(2))
  })
})

describe('[egm-lite] hallazgos de la revisión', () => {
  it('[1] reintentar tras perder la respuesta usa el mismo op_id: el servidor contesta ya_aplicada y el pedido queda confirmado', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: 'confirmado', total: 33000 } })
    srv.perderRespuesta = true
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    fireEvent.click(boton('Confirmar pedido'))
    expect(await screen.findByText('Pedido confirmado.')).toBeInTheDocument()
    expect(enviadas()).toHaveLength(2)
    expect(enviadas()[1]!.op_id).toBe(enviadas()[0]!.op_id)
    expect(await estadoLocal()).toBe('confirmado')
  })

  it('[2] E_ESTADO y E_REF piden un pull para que la pantalla se ponga al día', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'error', error: { codigo: 'E_ESTADO', mensaje: 'E_ESTADO: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    await screen.findByText(/ya cambió de estado/i)
    expect(refrescar).toHaveBeenCalled()
  })

  it('[3] si llega un cambio del otro socio con el panel de envío abierto, guardar no lo pisa', async () => {
    srv.manejadores['pedido_venta.editar_envio'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', transportadora: 'Envía', guia: 'G-9', entrega_tipo: 'transportadora', envio_costo: 8000, envio_cobrado: 5000, total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar envío' }))
    await db.pedidos_venta.put(pedido({ guia: 'G-9' }))      // llega por pull con el panel abierto
    await screen.findByText(/Guía: G-9/)
    escribir('Transportadora', 'Envía')
    fireEvent.click(boton('Guardar envío'))
    await screen.findByText('Envío guardado.')
    expect(enviadas()[0]!.datos).toEqual({ pedido_id: 'p1', transportadora: 'Envía' })
  })

  it('[5] «Agregar artículo» no ofrece los artículos inactivos', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar ítems' }))
    const agregar = screen.getByLabelText('Agregar artículo')
    expect(within(agregar).getByRole('option', { name: 'Panela en bloque' })).toBeInTheDocument()
    expect(within(agregar).queryByRole('option', { name: 'Artículo retirado' })).toBeNull()
  })

  it('[6] el error de una acción directa no se cuela en el panel que esté abierto', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'error', error: { codigo: 'E_ESTADO', mensaje: 'E_ESTADO: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar envío' }))
    fireEvent.click(boton('Confirmar pedido'))
    const aviso = await screen.findByText(/ya cambió de estado/i)
    expect(within(screen.getByRole('form', { name: 'Envío' })).queryByText(/ya cambió de estado/i)).toBeNull()
    expect(aviso).toBeInTheDocument()
  })

  it('[7] sin respuesta del servidor (red caída) avisa y no cambia el pedido', async () => {
    srv.caido = true
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(await estadoLocal()).toBe('recibido')
    expect(await db.outbox.count()).toBe(0)
  })

  it('[7] devolver: un rechazo del servidor sale dentro del panel de devolución', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'finalizado' }))
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'error', error: { codigo: 'E_ESTADO', mensaje: 'E_ESTADO: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar devolución' }))
    escribir('Motivo de la devolución', 'Dañado')
    fireEvent.click(boton('Confirmar devolución'))
    const panel = await screen.findByRole('form', { name: 'Devolución' })
    expect(await within(panel).findByText(/ya cambió de estado/i)).toBeInTheDocument()
  })

  it('[7][RN-VEN-03] completar la guía de un finalizado envía solo transportadora y guía', async () => {
    await db.pedidos_venta.put(pedido({ estado: 'finalizado' }))
    srv.manejadores['pedido_venta.editar_envio'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', transportadora: 'Servientrega', guia: 'F-1', entrega_tipo: 'transportadora', envio_costo: 8000, envio_cobrado: 5000, total: 33000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Completar guía' }))
    escribir('Número de guía', 'F-1')
    fireEvent.click(boton('Guardar envío'))
    await screen.findByText('Envío guardado.')
    expect(enviadas()[0]!.datos).toEqual({ pedido_id: 'p1', guia: 'F-1' })
  })

  it('[7] el descuento de un ítem viaja como número', async () => {
    srv.manejadores['pedido_venta.editar_items'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', subtotal: 25200, impuestos: 0, total: 30200, item_ids: ['i1'], advertencias: [] } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar ítems' }))
    escribir(/Descuento % de Café Villa Luz 250 g/, '10')
    fireEvent.click(boton('Guardar ítems'))
    await screen.findByText(/Ítems guardados/)
    expect((enviadas()[0]!.datos as { items: Array<Record<string, unknown>> }).items[0]).toMatchObject({ id: 'i1', descuento_pct: 10 })
  })
})

describe('[RF-PAG-01][RF-PAG-05] registrar cobro (T-M4-06)', () => {
  const conCobro = (extra: Record<string, unknown> = {}) =>
    pedido({ estado: 'confirmado', pagos: [{ id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }], ...extra })
  const cobros = async () => ((await db.pedidos_venta.get('p1'))?.['pagos'] as Array<{ id: string }>).map((g) => g.id)

  it('propone el saldo; un cobro parcial envía pago.cobrar y el saldo baja con lo que contestó el servidor', async () => {
    await db.pedidos_venta.put(conCobro())
    srv.manejadores['pago.cobrar'] = (op) => ({ status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, pedido_id: 'p1', valor: 5000, cobrado_neto: 15000, saldo: 18000 } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    expect(screen.getByLabelText(/Valor del cobro/)).toHaveValue('23.000')
    escribir(/Valor del cobro/, '5000')
    fireEvent.click(screen.getByRole('radio', { name: 'Daviplata' }))
    escribir(/Referencia/, 'D-77')
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(enviadas()[0]).toMatchObject({ tipo: 'pago.cobrar', datos: { pedido_id: 'p1', valor: 5000, medio: 'daviplata', referencia: 'D-77' } })
    expect(await cobros()).toHaveLength(2)
    expect(within(screen.getByLabelText('Saldo por cobrar')).getByText(/18\.000/)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
    expect(refrescar).toHaveBeenCalled()
  })

  it('[RN-PAG-02] más que el saldo no se envía y lo explica', async () => {
    await db.pedidos_venta.put(conCobro())
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    escribir(/Valor del cobro/, '23001')
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText(/no puede superar el saldo/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('[RN-PAG-02] E_SOBREPAGO del servidor sale en el panel, no cambia el pedido y pide un pull', async () => {
    await db.pedidos_venta.put(conCobro())
    srv.manejadores['pago.cobrar'] = () => ({ status: 'error', error: { codigo: 'E_SOBREPAGO', mensaje: 'E_SOBREPAGO: x' } })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    fireEvent.click(boton('Guardar cobro'))
    const panel = await screen.findByRole('form', { name: 'Cobro' })
    expect(await within(panel).findByText(/otro socio ya cobró/i)).toBeInTheDocument()
    expect(await cobros()).toEqual(['g1'])
    expect(refrescar).toHaveBeenCalled()
  })

  it('[D-009] sin conexión no envía nada', async () => {
    await db.pedidos_venta.put(conCobro())
    sinRed()
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('reintentar tras perder la respuesta reusa el id del pago y el op_id: no cobra dos veces', async () => {
    await db.pedidos_venta.put(conCobro())
    srv.manejadores['pago.cobrar'] = (op) => ({ status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, saldo: 0 } })
    srv.perderRespuesta = true
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    fireEvent.click(boton('Guardar cobro'))
    await screen.findByText(/no sabemos si el cobro quedó registrado/i)
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    const [a, b] = enviadas()
    expect(b?.op_id).toBe(a?.op_id)
    expect((b?.datos as { id: string }).id).toBe((a?.datos as { id: string }).id)
    expect(srv.aplicadas.size).toBe(1)
  })

  /** El servidor aplica el cobro pero la respuesta se pierde. */
  const perderCobro = async () => {
    await db.pedidos_venta.put(conCobro())
    srv.manejadores['pago.cobrar'] = (op) => ({ status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, saldo: 18000 } })
    srv.perderRespuesta = true
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    escribir(/Valor del cobro/, '5000')
    fireEvent.click(boton('Guardar cobro'))
    await screen.findByText(/no sabemos si el cobro quedó registrado/i)
  }
  const idPago = (n: number) => (enviadas()[n]?.datos as { id: string }).id
  const llegaPorPull = () =>
    db.pedidos_venta.put(conCobro({ pagos: [...(conCobro().pagos as unknown[]), { id: idPago(0), direccion: 'cobro', valor: 5000, medio: 'efectivo', fecha: '2026-12-04T10:00:00Z' }] }))

  it('[egm-lite 2][RN-PAG-02] respuesta perdida: avisa que no se sabe y pide un pull', async () => {
    await perderCobro()
    expect(refrescar).toHaveBeenCalled()
  })

  it('[egm-lite 2] cerrar y reabrir el panel conserva el intento: mismo pago y mismo op_id', async () => {
    await perderCobro()
    fireEvent.click(boton('Cerrar'))
    fireEvent.click(boton('Registrar cobro'))
    expect(screen.getByLabelText(/Valor del cobro/)).toHaveValue('5.000')
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(enviadas()[1]!.op_id).toBe(enviadas()[0]!.op_id)
    expect(idPago(1)).toBe(idPago(0))
    expect(srv.aplicadas.size).toBe(1)
  })

  it('[egm-lite 2] salir de la pantalla y volver conserva el intento', async () => {
    await perderCobro()
    cleanup()
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro' }))
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(idPago(1)).toBe(idPago(0))
    expect(srv.aplicadas.size).toBe(1)
  })

  it('[egm-lite 3] cambiar un campo al reintentar: E_DUPLICADO se explica en español, cierra el panel y pide un pull', async () => {
    await perderCobro()
    srv.manejadores['pago.cobrar'] = () => ({ status: 'error', error: { codigo: 'E_DUPLICADO', mensaje: 'duplicate key value violates unique constraint "pagos_pkey"' } })
    refrescar.mockClear()
    escribir(/Referencia/, 'X-1')
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText(/el intento anterior sí quedó registrado/i)).toBeInTheDocument()
    expect(screen.queryByText(/duplicate key/i)).toBeNull()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
    expect(idPago(1)).toBe(idPago(0))
    expect(refrescar).toHaveBeenCalled()
  })

  it('[egm-lite 4] si el pull ya trajo el pago con ese id, guardar lo da por registrado sin reenviar', async () => {
    await perderCobro()
    await llegaPorPull()
    await within(screen.getByLabelText('Saldo por cobrar')).findByText(/18\.000/)
    escribir(/Valor del cobro/, '23000')      // más que el saldo nuevo: no debe frenar en la validación local
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
    expect(enviadas()).toHaveLength(1)
  })

  it('[egm-lite 4] reabrir cuando el pago ya llegó avisa que quedó registrado y no abre el formulario', async () => {
    await perderCobro()
    fireEvent.click(boton('Cerrar'))
    await llegaPorPull()
    await within(screen.getByLabelText('Saldo por cobrar')).findByText(/18\.000/)
    fireEvent.click(boton('Registrar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
  })

  it.each(['E_SOBREPAGO', 'E_ESTADO'])('[egm-lite 4] %s en el reintento: si el pull trae el pago, es éxito', async (codigo) => {
    await perderCobro()
    srv.manejadores['pago.cobrar'] = () => ({ status: 'error', error: { codigo, mensaje: `${codigo}: x` } })
    refrescar.mockImplementation(async () => void (await llegaPorPull()))
    escribir(/Referencia/, 'X-1')
    fireEvent.click(boton('Guardar cobro'))
    expect(await screen.findByText('Cobro registrado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
  })

  it('sin saldo no ofrece «Registrar cobro»', async () => {
    await db.pedidos_venta.put(conCobro({ pagos: [{ id: 'g1', direccion: 'cobro', valor: 33000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }] }))
    montar()
    await screen.findByText('Cafetería La Plaza')
    expect(screen.queryByRole('button', { name: 'Registrar cobro' })).toBeNull()
  })
})

describe('[RF-PAG-01][RF-VEN-05] registrar cobro y finalizar (T-M4-05b)', () => {
  const abono = { id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }
  const conAbono = (extra: Record<string, unknown> = {}) => pedido({ estado: 'confirmado', pagos: [abono], ...extra })
  const pagado = (extra: Record<string, unknown> = {}) => conAbono({ pagos: [{ ...abono, valor: 33000 }], ...extra })
  const tipos = () => enviadas().map((o) => o.tipo)
  const cobrosLocales = async () => ((await db.pedidos_venta.get('p1'))?.['pagos'] as unknown[]).length

  beforeEach(() => {
    srv.manejadores['pago.cobrar'] = (op) => ({ status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, saldo: 0 } })
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: 'finalizado', total: 33000 } })
  })

  const cobrarYFinalizar = async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro y finalizar' }))
    fireEvent.click(boton('Cobrar y finalizar'))
  }

  it('envía el cobro del saldo y luego la finalización, en ese orden', async () => {
    await db.pedidos_venta.put(conAbono())
    await cobrarYFinalizar()
    expect(await screen.findByText('Cobro registrado y pedido finalizado.')).toBeInTheDocument()
    expect(tipos()).toEqual(['pago.cobrar', 'pedido_venta.cambiar_estado'])
    expect(enviadas()[0]).toMatchObject({ datos: { pedido_id: 'p1', valor: 23000 } })
    expect(enviadas()[1]).toMatchObject({ datos: { pedido_id: 'p1', estado: 'finalizado' } })
    expect(await estadoLocal()).toBe('finalizado')
    expect(await cobrosLocales()).toBe(2)
  })

  it('[RN-VEN-05] para finalizar hay que cobrar el saldo completo: un valor menor no se envía', async () => {
    await db.pedidos_venta.put(conAbono())
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro y finalizar' }))
    escribir(/Valor del cobro/, '5000')
    fireEvent.click(boton('Cobrar y finalizar'))
    expect(await screen.findByText(/cobrar el saldo completo/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('[E5] sin stock: el cobro queda, el pedido sigue confirmado y queda «Finalizar pedido»', async () => {
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'error', error: { codigo: 'E_STOCK', mensaje: 'E_STOCK: x' } })
    await db.pedidos_venta.put(conAbono())
    await cobrarYFinalizar()
    expect(await screen.findByText(/El cobro quedó registrado, pero el pedido no se finalizó\. No hay stock/)).toBeInTheDocument()
    expect(await estadoLocal()).toBe('confirmado')
    expect(await cobrosLocales()).toBe(2)
    expect(screen.getByRole('button', { name: 'Finalizar pedido' })).toBeInTheDocument()
  })

  it('[RN-PAG-02] si el cobro se rechaza, no se intenta finalizar', async () => {
    srv.manejadores['pago.cobrar'] = () => ({ status: 'error', error: { codigo: 'E_SOBREPAGO', mensaje: 'E_SOBREPAGO: x' } })
    await db.pedidos_venta.put(conAbono())
    await cobrarYFinalizar()
    expect(await screen.findByText(/otro socio ya cobró/i)).toBeInTheDocument()
    expect(tipos()).toEqual(['pago.cobrar'])
  })

  it('[E4][RNF-UX-03] pagado: «Finalizar pedido» pide confirmación y finaliza', async () => {
    await db.pedidos_venta.put(pagado())
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar pedido' }))
    expect(screen.queryByRole('button', { name: 'Registrar cobro y finalizar' })).toBeNull()
    expect(screen.getByText(/descuenta el inventario/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
    fireEvent.click(boton('Confirmar finalización'))
    expect(await screen.findByText('Pedido finalizado.')).toBeInTheDocument()
    expect(tipos()).toEqual(['pedido_venta.cambiar_estado'])
    expect(await estadoLocal()).toBe('finalizado')
  })

  it('[RF-VEN-05] transportadora sin costo de envío: lo explica y no deja enviar nada', async () => {
    await db.pedidos_venta.put(conAbono({ envio_costo: 0 }))
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro y finalizar' }))
    expect(screen.getByText(/indicar el costo del envío/i)).toBeInTheDocument()
    expect(boton('Cobrar y finalizar')).toBeDisabled()
    expect(enviadas()).toHaveLength(0)
  })

  it('[D-009] sin conexión no envía ni el cobro ni la finalización', async () => {
    await db.pedidos_venta.put(conAbono())
    sinRed()
    await cobrarYFinalizar()
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(enviadas()).toHaveLength(0)
  })

  it('respuesta perdida al finalizar: avisa que no se sabe y el reintento usa el mismo op_id', async () => {
    await db.pedidos_venta.put(pagado())
    srv.perderRespuesta = true
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar pedido' }))
    fireEvent.click(boton('Confirmar finalización'))
    expect(await screen.findByText(/no sabemos si el pedido quedó finalizado/i)).toBeInTheDocument()
    fireEvent.click(boton('Confirmar finalización'))
    expect(await screen.findByText('Pedido finalizado.')).toBeInTheDocument()
    const [a, b] = enviadas()
    expect(b?.op_id).toBe(a?.op_id)
  })
})

describe('[egm-lite] cobrar y finalizar: hallazgos de CAM-114', () => {
  const abono = { id: 'g1', direccion: 'cobro', valor: 10000, medio: 'nequi', fecha: '2026-12-03T10:00:00Z' }
  const conAbono = (extra: Record<string, unknown> = {}) => pedido({ estado: 'confirmado', pagos: [abono], ...extra })
  const pagado = () => conAbono({ pagos: [{ ...abono, valor: 33000 }] })
  const tipos = () => enviadas().map((o) => o.tipo)
  const rechaza = (codigo: string) => () => ({ status: 'error' as const, error: { codigo, mensaje: `${codigo}: x` } })

  beforeEach(() => {
    srv.manejadores['pago.cobrar'] = (op) => ({ status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, saldo: 0 } })
    srv.manejadores['pedido_venta.cambiar_estado'] = () => ({ status: 'ok', resultado: { pedido_id: 'p1', estado: 'finalizado', total: 33000 } })
  })

  const abrirCobrar = async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar cobro y finalizar' }))
  }
  const abrirFinalizar = async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar pedido' }))
    fireEvent.click(boton('Confirmar finalización'))
  }

  it('[1] cobro sin respuesta que ya llegó por el pull: reintentar también finaliza', async () => {
    await db.pedidos_venta.put(conAbono())
    srv.perderRespuesta = true
    await abrirCobrar()
    fireEvent.click(boton('Cobrar y finalizar'))
    await screen.findByText(/no sabemos si el cobro quedó registrado/i)
    const id = (enviadas()[0]?.datos as { id: string }).id
    await db.pedidos_venta.put(conAbono({ pagos: [abono, { ...abono, id, valor: 23000 }] }))
    await screen.findByRole('button', { name: 'Finalizar pedido' })
    fireEvent.click(boton('Cobrar y finalizar'))
    expect(await screen.findByText('Cobro registrado y pedido finalizado.')).toBeInTheDocument()
    expect(tipos()).toEqual(['pago.cobrar', 'pedido_venta.cambiar_estado'])
    expect(await estadoLocal()).toBe('finalizado')
  })

  it('[3] E_ESTADO al finalizar un pedido que ya quedó finalizado es éxito', async () => {
    await db.pedidos_venta.put(pagado())
    srv.manejadores['pedido_venta.cambiar_estado'] = rechaza('E_ESTADO')
    refrescar.mockImplementation(async () => void (await db.pedidos_venta.put({ ...pagado(), estado: 'finalizado' })))
    await abrirFinalizar()
    expect(await screen.findByText('Pedido finalizado.')).toBeInTheDocument()
    expect(screen.queryByText(/ya cambió de estado/i)).toBeNull()
  })

  it('[4] respuesta perdida al finalizar tras el cobro: no afirma que no se finalizó', async () => {
    await db.pedidos_venta.put(conAbono())
    srv.manejadores['pago.cobrar'] = (op) => {
      srv.perderRespuesta = false
      return { status: 'ok', resultado: { pago_id: (op.datos as { id: string }).id, saldo: 0 } }
    }
    srv.manejadores['pedido_venta.cambiar_estado'] = () => {
      srv.perderRespuesta = true
      return { status: 'ok', resultado: { pedido_id: 'p1', estado: 'finalizado' } }
    }
    await abrirCobrar()
    fireEvent.click(boton('Cobrar y finalizar'))
    expect(await screen.findByText(/^El cobro quedó registrado\. Se perdió la conexión y no sabemos si el pedido quedó finalizado/)).toBeInTheDocument()
    expect(screen.queryByText(/no se finalizó/i)).toBeNull()
  })

  it.each(['E_PAGO', 'E_ENVIO'])('[5] %s al finalizar pide un pull', async (codigo) => {
    await db.pedidos_venta.put(pagado())
    srv.manejadores['pedido_venta.cambiar_estado'] = rechaza(codigo)
    await abrirFinalizar()
    await waitFor(() => expect(refrescar).toHaveBeenCalled())
  })

  it('[6] si el pull cierra el panel, el error sigue visible', async () => {
    await db.pedidos_venta.put(pagado())
    srv.manejadores['pedido_venta.cambiar_estado'] = rechaza('E_ESTADO')
    refrescar.mockImplementation(async () => void (await db.pedidos_venta.put({ ...pagado(), estado: 'cancelado' })))
    await abrirFinalizar()
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Finalizar' })).toBeNull())
    expect(screen.getByText(/ya cambió de estado/i)).toBeInTheDocument()
  })

  it('[7] mientras finaliza, el panel sigue abierto con «Guardando…»', async () => {
    await db.pedidos_venta.put(conAbono())
    let soltar: () => void = () => {}
    const original = srv.aplicar.bind(srv)
    vi.spyOn(srv, 'aplicar').mockImplementation(async (ops, signal) => {
      if (ops[0]?.tipo === 'pedido_venta.cambiar_estado') await new Promise<void>((r) => (soltar = r))
      return original(ops, signal)
    })
    await abrirCobrar()
    fireEvent.click(boton('Cobrar y finalizar'))
    await waitFor(async () => expect((await db.pedidos_venta.get('p1'))?.['pagos']).toHaveLength(2))
    expect(await screen.findByRole('button', { name: 'Guardando…' })).toBeDisabled()
    soltar()
    expect(await screen.findByText('Cobro registrado y pedido finalizado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cobro' })).toBeNull()
  })
})
