// Lista de pedidos de venta (T-M4-04, CAM-57, D-024): filtros, orden, vistas y la fila, sobre lo que hay en Dexie.
// TypeScript sin React salvo `usePedidos`. Una fila local incompleta (sin ítems, pagos, total o fecha) nunca lanza.
import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { saldoPedido, type PagoPedido } from '../../domain/totals'
import type { CaminoDB, Fila, Tercero } from '../../infra/db/db'
import { fechaBogota } from '../../lib/formato'
import { coincideTercero } from '../terceros/terceros'

export interface FiltrosVentas {
  /** `''` = todos. Las vistas «Por confirmar» y «Esperando pago» son atajos de `recibido` y `confirmado`. */
  estado: string
  origen: string
  /** Cliente: nombre, teléfono o documento. */
  texto: string
  /** `AAAA-MM-DD` de Bogotá, extremos incluidos. */
  desde: string
  hasta: string
}

export const FILTROS_VACIOS: FiltrosVentas = { estado: '', origen: '', texto: '', desde: '', hasta: '' }

export interface FilaVenta {
  id: string
  cliente: string
  estado: string
  total: number
  /** total − cobrado neto (RN-PAG-01). */
  saldo: number
  fecha: string
  origen: string
}

export const ETIQUETA_ESTADO_VENTA: Record<string, { texto: string; tono: 'neutro' | 'acento' | 'advertencia' | 'peligro' | 'exito' }> = {
  recibido: { texto: 'Recibido', tono: 'advertencia' },
  confirmado: { texto: 'Confirmado', tono: 'acento' },
  finalizado: { texto: 'Finalizado', tono: 'exito' },
  cancelado: { texto: 'Cancelado', tono: 'neutro' },
  devuelto: { texto: 'Devuelto', tono: 'peligro' },
}

const texto = (v: unknown) => (typeof v === 'string' ? v : '')

/** Número de verdad o null: `''`, `null`, `true` o `[]` no valen 0 ni 1 por accidente. */
function numero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** Un pedido borrado (deleted_at) no sale en la lista ni en los contadores. */
const vivo = (p: Fila) => !p['deleted_at']

/** «Desde» posterior a «Hasta»: ningún día cumple; la pantalla lo avisa. */
export const rangoInvertido = (f: FiltrosVentas) => Boolean(f.desde && f.hasta && f.desde > f.hasta)

/** Milisegundos de la fecha del pedido, o null si no trae una válida. */
function tiempo(p: Fila): number | null {
  const t = Date.parse(texto(p['fecha']))
  return Number.isNaN(t) ? null : t
}

function diaBogota(p: Fila): string | null {
  try {
    return typeof p['fecha'] === 'string' && p['fecha'] ? fechaBogota(p['fecha']) : null
  } catch {
    return null
  }
}

function pagosDe(p: Fila): PagoPedido[] {
  const crudos = Array.isArray(p['pagos']) ? (p['pagos'] as unknown[]) : []
  return crudos.flatMap((x) => {
    if (!x || typeof x !== 'object') return []
    const { direccion, valor } = x as { direccion?: unknown; valor?: unknown }
    const n = numero(valor)
    return (direccion === 'cobro' || direccion === 'reembolso') && n !== null ? [{ direccion, valor: n } as PagoPedido] : []
  })
}

const totalDe = (p: Fila) => numero(p['total']) ?? 0

/** Pedidos filtrados y ordenados: el más reciente primero; los que no traen fecha válida, al final y en su orden. */
export function filtrarPedidos(pedidos: readonly Fila[], clientes: readonly Fila[], f: FiltrosVentas): Fila[] {
  const q = f.texto.trim()
  // Un cliente borrado sigue sirviendo para buscar sus pedidos (históricos).
  const ids = q ? new Set(clientes.filter((c) => coincideTercero(c as Tercero, q)).map((c) => String(c['id']))) : null
  const salida = pedidos.filter(vivo).filter((p) => {
    if (f.estado && p['estado'] !== f.estado) return false
    if (f.origen && p['origen'] !== f.origen) return false
    if (ids && !ids.has(texto(p['cliente_id']))) return false
    if (f.desde || f.hasta) {
      const dia = diaBogota(p)
      if (dia === null) return false
      if (f.desde && dia < f.desde) return false
      if (f.hasta && dia > f.hasta) return false
    }
    return true
  })
  return [...salida].sort((a, b) => {
    const ta = tiempo(a)
    const tb = tiempo(b)
    if (ta === null && tb === null) return 0
    if (ta === null) return 1
    if (tb === null) return -1
    return tb - ta
  })
}

/** Contadores de las vistas, sobre todos los pedidos locales (no cambian con los demás filtros). */
export function contarVistas(todos: readonly Fila[]): { todos: number; recibido: number; confirmado: number } {
  const pedidos = todos.filter(vivo)
  return {
    todos: pedidos.length,
    recibido: pedidos.filter((p) => p['estado'] === 'recibido').length,
    confirmado: pedidos.filter((p) => p['estado'] === 'confirmado').length,
  }
}

/** Lo que muestra una fila. `nombres` es `null` mientras no se leen los clientes: no se inventa un nombre. */
export function filaVenta(p: Fila, nombres: ReadonlyMap<string, string> | null): FilaVenta {
  const total = totalDe(p)
  return {
    id: String(p['id']),
    cliente: nombres ? nombres.get(texto(p['cliente_id'])) || 'Cliente sin nombre' : '…',
    estado: texto(p['estado']),
    total,
    saldo: saldoPedido(total, pagosDe(p)),
    fecha: texto(p['fecha']),
    origen: texto(p['origen']),
  }
}

export type CargaPedidos = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; pedidos: Fila[] }

/** Los pedidos locales en vivo: el que crea la app o trae el pull aparece solo, sin red. */
export function usePedidos(db: CaminoDB): CargaPedidos {
  const [carga, setCarga] = useState<CargaPedidos>({ fase: 'cargando' })
  useEffect(() => {
    const sub = liveQuery(() => db.pedidos_venta.toArray()).subscribe({
      next: (pedidos) => setCarga({ fase: 'listo', pedidos }),
      error: () => setCarga({ fase: 'error' }),
    })
    return () => sub.unsubscribe()
  }, [db])
  return carga
}
