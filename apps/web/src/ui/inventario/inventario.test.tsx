// Pantalla de stock (T-M6-01, CAM-66): RF-INV-01, RF-INV-05, RN-INV-02, E15. Datos ficticios.
import { render, screen, within } from '@testing-library/react'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogoApi } from '../../application/catalogo/catalogoApi'
import { CatalogoProvider } from '../../application/catalogo/contexto'
import { CaminoDB } from '../../infra/db/db'
import { Inventario } from './Inventario'

let db: CaminoDB

const fila = (articulo_id: string, extra: Record<string, unknown> = {}) => ({
  articulo_id,
  fisico: 0,
  comprometido: 0,
  en_camino: 0,
  disponible_para_prometer: 0,
  faltante: 0,
  costo_promedio: 0,
  ...extra,
})

beforeEach(async () => {
  db = new CaminoDB('camino', { indexedDB: new IDBFactory(), IDBKeyRange })
  await db.open()
  await db.productos.put({ id: 'pr1', nombre: 'Café Jardín', activo: true })
  await db.articulos.bulkPut([
    { id: 'a1', producto_id: 'pr1', nombre: 'Café 500 g', unidad_inventario: 'und', activo: true },
    { id: 'a2', producto_id: 'pr1', nombre: 'Crema de cacao', unidad_inventario: 'und', activo: true },
  ])
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

function montar() {
  return render(
    <CatalogoProvider db={db} api={{} as unknown as CatalogoApi} refrescar={async () => {}}>
      <MemoryRouter>
        <Inventario />
      </MemoryRouter>
    </CatalogoProvider>,
  )
}

const tarjeta = async (nombre: string) => within(await screen.findByRole('listitem', { name: nombre }))
/** El valor (`dd`) que acompaña a una etiqueta (`dt`) dentro de la tarjeta. */
const dato = (t: Awaited<ReturnType<typeof tarjeta>>, etiqueta: string) => t.getByText(etiqueta).nextElementSibling?.textContent

describe('pantalla de stock', () => {
  it('[RF-INV-01][RN-INV-02] muestra físico, comprometido, en camino, disponible y costo promedio', async () => {
    await db.stock.put(
      fila('a1', { fisico: 20, comprometido: 5, en_camino: 2.5, disponible_para_prometer: 17.5, costo_promedio: 11000 }),
    )
    montar()
    const t = await tarjeta('Café 500 g')
    expect(dato(t, 'Físico')).toBe('20 und')
    expect(dato(t, 'Comprometido')).toBe('5')
    expect(dato(t, 'En camino')).toBe('2,5')
    expect(dato(t, 'Disponible')).toBe('17,5')
    expect(dato(t, 'Costo promedio')).toBe('$11.000')
  })

  it('[RF-INV-01][E5] el faltante se destaca y ese artículo va primero', async () => {
    await db.stock.bulkPut([
      fila('a1', { fisico: 3, disponible_para_prometer: 3 }),
      fila('a2', { comprometido: 8, disponible_para_prometer: -8, faltante: 8 }),
    ])
    montar()
    expect((await tarjeta('Crema de cacao')).getByText('Faltan 8')).toBeInTheDocument()
    expect((await tarjeta('Café 500 g')).queryByText(/Faltan/)).toBeNull()
    expect(screen.getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual([
      'Crema de cacao',
      'Café 500 g',
    ])
  })

  it('[RF-INV-01] sin movimientos muestra ceros y el costo como «—»', async () => {
    await db.stock.put(fila('a1'))
    montar()
    const t = await tarjeta('Café 500 g')
    expect(dato(t, 'Físico')).toBe('0 und')
    expect(dato(t, 'Costo promedio')).toBe('—')
  })

  it('[RF-INV-01] oculta lo borrado y lo inactivo sin existencias; lo inactivo con stock se marca', async () => {
    await db.articulos.bulkPut([
      { id: 'a3', producto_id: 'pr1', nombre: 'Viejo sin stock', activo: false },
      { id: 'a4', producto_id: 'pr1', nombre: 'Viejo con stock', activo: false },
      { id: 'a5', producto_id: 'pr1', nombre: 'Borrado', activo: true, deleted_at: '2026-11-01T00:00:00Z' },
    ])
    await db.stock.bulkPut([fila('a1'), fila('a3'), fila('a4', { fisico: 2, disponible_para_prometer: 2 }), fila('a5')])
    montar()
    expect((await tarjeta('Viejo con stock')).getByText('Inactivo')).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'Viejo sin stock' })).toBeNull()
    expect(screen.queryByRole('listitem', { name: 'Borrado' })).toBeNull()
  })

  it('[RF-INV-05][E15] sin conexión muestra lo guardado con «Datos al dd/mm/aaaa, hh:mm» de Bogotá', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await db.stock.put(fila('a1', { fisico: 4 }))
    await db.sync_meta.put({ tabla: 'global', last_sync: '2026-11-18T15:05:00Z' })
    montar()
    expect(await screen.findByText('Datos al 18/11/2026, 10:05')).toBeInTheDocument()
    expect(dato(await tarjeta('Café 500 g'), 'Físico')).toBe('4 und')
  })

  it('[RF-INV-05] sin datos aún lo dice y no falla', async () => {
    montar()
    expect(await screen.findByText(/Todavía no hay datos de inventario/)).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).toBeNull()
  })
})
