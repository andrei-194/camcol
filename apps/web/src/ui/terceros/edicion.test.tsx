import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { TercerosApiProvider } from '../../application/terceros/contexto'
import type { TercerosApi } from '../../application/terceros/tercerosApi'
import { CaminoDB } from '../../infra/db/db'
import { crearPendientesService } from '../../infra/sync/pendientesService'
import { crearServidorSimulado } from '../../infra/sync/servidorSimulado'
import { PendientesProvider } from '../pendientes/contexto'
import { TerceroDetalle } from './TerceroDetalle'
import { TerceroEditar } from './TerceroEditar'
import { Terceros } from './Terceros'

let db: CaminoDB
let api: { [K in keyof TercerosApi]: ReturnType<typeof vi.fn> }
let refrescar: Mock<() => Promise<void>>

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  await db.open()
  api = {
    editarTercero: vi.fn(async () => ({ ok: true })),
    borrarTercero: vi.fn(async () => ({ ok: true })),
  }
  refrescar = vi.fn(async () => {})
  await db.terceros.bulkPut([
    { id: 't1', nombre: 'Doña María Pérez', telefono: '3001234567', tipo_documento: 'CC', numero_documento: '1020304050', roles: ['proveedor'], es_proveedor: true, es_cliente: false },
    {
      id: 't2', nombre: 'Tienda La Esquina', telefono: '3109998877', roles: ['cliente'], es_cliente: true, es_proveedor: false,
      consentimiento_datos: true, consentimiento_en: '2026-11-01T10:00:00Z',
    },
    { id: 't3', nombre: 'Don Luis', telefono: '3205550000', roles: ['proveedor'], es_proveedor: true, _pendiente: 'op-9' },
    { id: 't4', nombre: 'Doña Borrada', telefono: '3001112233', roles: ['cliente'], es_cliente: true, deleted_at: '2026-11-30T10:00:00Z' },
  ])
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

const sinRed = () => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
}

function montar(ruta: string) {
  const servicio = crearPendientesService({ db, api: crearServidorSimulado() })
  return render(
    <PendientesProvider db={db} servicio={servicio}>
      <TercerosApiProvider api={api as unknown as TercerosApi} refrescar={refrescar}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/terceros" element={<Terceros />} />
            <Route path="/terceros/:id" element={<TerceroDetalle />} />
            <Route path="/terceros/:id/editar" element={<TerceroEditar />} />
          </Routes>
        </MemoryRouter>
      </TercerosApiProvider>
    </PendientesProvider>,
  )
}
const escribir = (etiqueta: RegExp | string, valor: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })

describe('[RF-TER-06] detalle: acciones según el estado del tercero', () => {
  it('un tercero vivo ofrece Editar y Borrar', async () => {
    montar('/terceros/t2')
    expect(await screen.findByRole('button', { name: 'Editar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeInTheDocument()
  })

  it('un tercero ⏳ sin subir no se edita ni se borra: dice que se suba primero', async () => {
    montar('/terceros/t3')
    expect(await screen.findByText(/súbelo primero/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull()
  })

  it('un tercero borrado se puede ver (los históricos lo leen), marcado, sin acciones', async () => {
    montar('/terceros/t4')
    expect(await screen.findByText('Doña Borrada')).toBeInTheDocument()
    expect(screen.getByText(/borrado/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull()
  })

  it('sin conexión, Editar y Borrar dicen «Requiere conexión» y no abren nada', async () => {
    sinRed()
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Nombre')).toBeNull() // no abrió el formulario
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    expect(screen.queryByRole('alertdialog')).toBeNull() // ni la confirmación
    expect(api.editarTercero).not.toHaveBeenCalled()
    expect(api.borrarTercero).not.toHaveBeenCalled()
  })
})

describe('[RF-TER-06][E19] editar', () => {
  it('abre el formulario con los datos y guarda solo lo cambiado; luego pide el pull y vuelve al detalle', async () => {
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }))
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Tienda La Esquina')
    expect(screen.getByLabelText('Teléfono')).toHaveValue('3109998877')
    escribir('Teléfono', '3112223344')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/cambios guardados/i)).toBeInTheDocument()
    // Solo el teléfono: ni consentimiento ni rol ni lista de precios.
    expect(api.editarTercero).toHaveBeenCalledWith('t2', { telefono: '3112223344' })
    expect(refrescar).toHaveBeenCalledTimes(1)
  })

  it('sin cambios no llama al servidor', async () => {
    montar('/terceros/t2/editar')
    fireEvent.click(await screen.findByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/no hay cambios/i)).toBeInTheDocument()
    expect(api.editarTercero).not.toHaveBeenCalled()
  })

  it('valida como el alta: nombre obligatorio y teléfono de 7 a 15 dígitos, sin llamar al servidor', async () => {
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Nombre', '')
    escribir('Teléfono', '123')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/escribe el nombre/i)).toBeInTheDocument()
    expect(screen.getByText(/entre 7 y 15 dígitos/i)).toBeInTheDocument()
    expect(api.editarTercero).not.toHaveBeenCalled()
  })

  it('[RN-DAT-01] agregar el rol cliente a un proveedor exige el consentimiento', async () => {
    montar('/terceros/t1/editar')
    await screen.findByLabelText('Nombre')
    fireEvent.click(screen.getByRole('radio', { name: 'Ambos' }))
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/consentimiento de datos es obligatorio/i)).toBeInTheDocument()
    expect(api.editarTercero).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox', { name: /autoriza.*datos/i }))
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    await waitFor(() => expect(api.editarTercero).toHaveBeenCalledTimes(1))
    expect(api.editarTercero.mock.calls[0]![1]).toMatchObject({ es_cliente: true, consentimiento_datos: true })
  })

  it('número de documento repetido: muestra la causa y deja el formulario como estaba', async () => {
    api.editarTercero.mockResolvedValueOnce({ ok: false, motivo: 'rechazo', mensaje: 'Ese número de documento ya lo tiene otro tercero.' })
    montar('/terceros/t1/editar')
    await screen.findByLabelText('Nombre')
    escribir('Documento', '777')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/ya lo tiene otro tercero/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Documento')).toHaveValue('777') // no se pierde lo escrito
    expect(screen.queryByText(/cambios guardados/i)).toBeNull()
  })

  it('el tercero ya no está disponible (lo borró el otro socio): lo dice y actualiza el teléfono', async () => {
    api.editarTercero.mockResolvedValueOnce({ ok: false, motivo: 'no_disponible', mensaje: 'Ya no está disponible: otro socio lo borró o cambió.' })
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/ya no está disponible/i)).toBeInTheDocument()
    expect(refrescar).toHaveBeenCalledTimes(1)
  })

  it('sesión vencida: pide volver a entrar y conserva lo escrito', async () => {
    api.editarTercero.mockResolvedValueOnce({ ok: false, motivo: 'sesion', mensaje: 'Tu sesión venció. Vuelve a entrar; lo que escribiste se conserva.' })
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/vuelve a entrar/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Teléfono')).toHaveValue('3112223344')
  })

  it('[D-009] sin conexión no se guarda ni se encola nada', async () => {
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    sinRed()
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(api.editarTercero).not.toHaveBeenCalled()
    expect(await db.outbox.count()).toBe(0)
  })

  it('un tercero ⏳ o inexistente no se puede editar por la dirección directa', async () => {
    montar('/terceros/t3/editar')
    expect(await screen.findByText(/súbelo primero/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Nombre')).toBeNull()
  })

  it('doble envío del formulario: guarda una sola vez (no depende de que el botón esté deshabilitado)', async () => {
    let soltar = () => {}
    api.editarTercero.mockImplementationOnce(() => new Promise((res) => { soltar = () => res({ ok: true }) }))
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    const formulario = screen.getByRole('button', { name: /guardar cambios/i }).closest('form')!
    fireEvent.submit(formulario)
    fireEvent.submit(formulario)
    soltar()
    await screen.findByText(/cambios guardados/i)
    expect(api.editarTercero).toHaveBeenCalledTimes(1)
  })

  it('[hallazgo 1] lo guardado se ve al instante, aunque el pull no actualice nada', async () => {
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    await screen.findByText(/cambios guardados/i)
    expect(await screen.findByText('3112223344')).toBeInTheDocument() // el detalle ya muestra el teléfono nuevo
    expect((await db.terceros.get('t2'))?.['telefono']).toBe('3112223344')
  })

  it('[hallazgo 1] agregar el rol cliente actualiza también los roles locales', async () => {
    montar('/terceros/t1/editar')
    await screen.findByLabelText('Nombre')
    fireEvent.click(screen.getByRole('radio', { name: 'Ambos' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /autoriza.*datos/i }))
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    await screen.findByText(/cambios guardados/i)
    expect((await db.terceros.get('t1'))?.roles).toEqual(['cliente', 'proveedor'])
  })

  it('[hallazgo 2] el pull no bloquea la pantalla: si tarda o nunca responde, igual vuelve al detalle', async () => {
    refrescar.mockImplementation(() => new Promise<void>(() => {}))
    montar('/terceros/t2/editar')
    await screen.findByLabelText('Nombre')
    escribir('Teléfono', '3112223344')
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))
    expect(await screen.findByText(/cambios guardados/i)).toBeInTheDocument()
    expect(refrescar).toHaveBeenCalledTimes(1)
  })
})

describe('[RF-TER-06][RNF-UX-03][E19] borrar', () => {
  it('pide confirmación: cancelar no borra nada', async () => {
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(within(dialogo).getByText(/¿borrar a tienda la esquina\?/i)).toBeInTheDocument()
    expect(within(dialogo).getByText(/no se puede deshacer/i)).toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.borrarTercero).not.toHaveBeenCalled()
  })

  it('al confirmar: borra, pide el pull, vuelve a la lista y ya no sale en la lista ni en la búsqueda', async () => {
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText(/tercero borrado/i)).toBeInTheDocument()
    expect(api.borrarTercero).toHaveBeenCalledWith('t2')
    expect(refrescar).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Doña María Pérez')).toBeInTheDocument()
    expect(screen.queryByText('Tienda La Esquina')).toBeNull()
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'esquina' } })
    expect(screen.queryByText('Tienda La Esquina')).toBeNull()
  })

  it('la lista nunca muestra terceros borrados', async () => {
    montar('/terceros')
    expect(await screen.findByText('Tienda La Esquina')).toBeInTheDocument()
    expect(screen.queryByText('Doña Borrada')).toBeNull()
  })

  it('si el servidor falla, lo dice y el tercero sigue en la lista', async () => {
    api.borrarTercero.mockResolvedValueOnce({ ok: false, motivo: 'rechazo', mensaje: 'El servidor rechazó el cambio.' })
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText(/el servidor rechazó el cambio/i)).toBeInTheDocument()
    expect(screen.getByText('Tienda La Esquina')).toBeInTheDocument()
  })

  it('si el tercero ya no está disponible, lo dice y actualiza el teléfono', async () => {
    api.borrarTercero.mockResolvedValueOnce({ ok: false, motivo: 'no_disponible', mensaje: 'Ya no está disponible: otro socio lo borró o cambió.' })
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText(/ya no está disponible/i)).toBeInTheDocument()
    expect(refrescar).toHaveBeenCalledTimes(1)
  })

  it('[hallazgo 1] al borrar, la fila local queda marcada aunque el pull no actualice nada', async () => {
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    await screen.findByText(/tercero borrado/i)
    expect((await db.terceros.get('t2'))?.['deleted_at']).toBeTruthy()
  })

  it('[hallazgo 2] el pull tras borrar no bloquea: igual vuelve a la lista', async () => {
    refrescar.mockImplementation(() => new Promise<void>(() => {}))
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText(/tercero borrado/i)).toBeInTheDocument()
  })

  it('doble envío de la confirmación: borra una sola vez', async () => {
    let soltar = () => {}
    api.borrarTercero.mockImplementationOnce(() => new Promise((res) => { soltar = () => res({ ok: true }) }))
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    const si = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' })
    fireEvent.click(si)
    fireEvent.click(si)
    soltar()
    await screen.findByText(/tercero borrado/i)
    expect(api.borrarTercero).toHaveBeenCalledTimes(1)
  })

  it('si se pierde la señal entre abrir la confirmación y confirmar, dice «Requiere conexión» y no borra', async () => {
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    const si = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' })
    sinRed()
    fireEvent.click(si)
    expect(await screen.findByText(/requiere conexión/i)).toBeInTheDocument()
    expect(api.borrarTercero).not.toHaveBeenCalled()
  })

  it('sesión vencida al borrar: lo dice con el mensaje del servidor, no borra en el teléfono y no pide pull', async () => {
    api.borrarTercero.mockResolvedValueOnce({ ok: false, motivo: 'sesion', mensaje: 'Tu sesión venció. Vuelve a entrar; lo que escribiste se conserva.' })
    montar('/terceros/t2')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, borrar' }))
    expect(await screen.findByText(/vuelve a entrar/i)).toBeInTheDocument()
    expect((await db.terceros.get('t2'))?.['deleted_at']).toBeUndefined()
    expect(refrescar).not.toHaveBeenCalled()
  })
})

describe('[hallazgo 3][hallazgo 6] la pantalla sigue a los datos locales', () => {
  it('si el pull marca borrado al tercero que se está viendo, el detalle se actualiza solo (sin Editar ni Borrar)', async () => {
    montar('/terceros/t2')
    await screen.findByRole('button', { name: 'Editar' })
    await db.terceros.update('t2', { deleted_at: '2026-12-01T16:00:00Z' })
    expect(await screen.findByText(/borrado/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull()
  })

  it('si todos los terceros están borrados, la lista dice que aún no hay terceros (no «sin resultados»)', async () => {
    await db.terceros.toCollection().modify({ deleted_at: '2026-11-30T10:00:00Z' })
    montar('/terceros')
    expect(await screen.findByText(/aún no hay terceros/i)).toBeInTheDocument()
    expect(screen.queryByText(/sin resultados/i)).toBeNull()
  })
})
