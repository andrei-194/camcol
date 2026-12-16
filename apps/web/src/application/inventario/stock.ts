// Pantalla de stock (T-M6-01, RF-INV-01/05). Solo lee lo que dejó `sync_pull`: las cantidades y el costo los
// calcula el servidor (regla 3) y aquí no se estima nada con lo que está sin subir (D-009).
import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import type { CaminoDB, Fila, Stock } from '../../infra/db/db'

export interface ExistenciaArticulo {
  articuloId: string
  nombre: string
  unidad: string
  inactivo: boolean
  fisico: number
  comprometido: number
  enCamino: number
  disponible: number
  faltante: number
  costoPromedio: number
}

function numero(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Una fila por artículo con stock sincronizado: primero los que tienen faltante y luego por nombre. Se omiten los
 * borrados y los inactivos en cero (ya no se manejan).
 */
export function construirExistencias(stock: Stock[], articulos: Fila[]): ExistenciaArticulo[] {
  const porId = new Map(articulos.map((a) => [a.id, a]))
  const filas: ExistenciaArticulo[] = []
  for (const s of stock) {
    const a = porId.get(s.articulo_id)
    if (!a || a['deleted_at']) continue
    const e: ExistenciaArticulo = {
      articuloId: s.articulo_id,
      nombre: String(a['nombre'] ?? ''),
      unidad: String(a['unidad_inventario'] || 'und'),
      inactivo: a['activo'] === false,
      fisico: numero(s['fisico']),
      comprometido: numero(s['comprometido']),
      enCamino: numero(s['en_camino']),
      disponible: numero(s['disponible_para_prometer']),
      faltante: numero(s['faltante']),
      costoPromedio: numero(s['costo_promedio']),
    }
    if (e.inactivo && !e.fisico && !e.comprometido && !e.enCamino) continue
    filas.push(e)
  }
  return filas.sort((x, y) => Number(y.faltante > 0) - Number(x.faltante > 0) || x.nombre.localeCompare(y.nombre, 'es'))
}

export type CargaStock =
  | { fase: 'cargando' }
  | { fase: 'error' }
  | { fase: 'listo'; existencias: ExistenciaArticulo[]; ultimoPull: string | null }

/** Lee Dexie en vivo: funciona sin conexión y se actualiza con cada pull. */
export function useStock(db: CaminoDB): CargaStock {
  const [carga, setCarga] = useState<CargaStock>({ fase: 'cargando' })
  useEffect(() => {
    const sub = liveQuery(async () => {
      const [stock, articulos, meta] = await Promise.all([
        db.stock.toArray(),
        db.articulos.toArray(),
        db.sync_meta.get('global'),
      ])
      return { existencias: construirExistencias(stock, articulos), ultimoPull: meta?.last_sync ?? null }
    }).subscribe({
      next: (d) => setCarga({ fase: 'listo', ...d }),
      error: () => setCarga({ fase: 'error' }),
    })
    return () => sub.unsubscribe()
  }, [db])
  return carga
}
