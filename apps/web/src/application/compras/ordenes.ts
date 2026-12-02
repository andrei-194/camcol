// Detalle de la orden de compra (T-M5-02, CAM-62, RF-COM-03/05/08, RN-COM-01/02/03, [E8]): la vista de una orden con lo
// que aún no se sube, qué acciones se ofrecen, validación y armado de `orden_compra.recibir`, `.pagar` y `.cancelar`
// (PLAN §4.3, 0018). El servidor revalida todo (regla 3); esto da mensajes rápidos, también sin señal.
import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import type { CaminoDB, Fila, OpOutbox } from '../../infra/db/db'
import { formatCantidad } from '../../lib/formato'
import { parseValor } from '../gastos/gastos'
import { MEDIOS_PAGO, parseMilesimas } from './compras'

const fila = (v: unknown): Fila[] => (Array.isArray(v) ? (v as Fila[]) : [])
const numero = (v: unknown) => Number(v ?? 0) || 0
/** Milésimas enteras: sumar y restar cantidades sin error de coma flotante. */
const mil = (v: unknown) => Math.round(numero(v) * 1000)
const centavos = (v: unknown) => Math.round(numero(v) * 100)

export interface ItemVista {
  id: string
  articuloId: string
  pedido: number
  /** Lo que el servidor ya tiene recibido. */
  recibido: number
  /** Lo recibido en operaciones que este teléfono aún no sube. */
  enOutbox: number
  /** Lo que falta por recibir, descontando lo que aún no se sube. */
  pendiente: number
  costo: number
}

export interface VistaOrden {
  id: string
  estado: string
  modalidad: string
  proveedorId: string
  fecha: string
  total: number
  pagado: number
  pagadoEnOutbox: number
  saldo: number
  items: ItemVista[]
  tieneRecepciones: boolean
  /** Operaciones de recibir o pagar esta orden que no se han subido (también las que están en error o revisión). */
  opsSinSubir: number
  /**
   * La orden misma aún no está en el servidor (se registró sin señal): recibir, pagar o cancelar darían `E_REF`.
   * Primero hay que subirla en Pendientes.
   */
  ordenSinSubir: boolean
}

const TIPOS_POSTERIORES = ['orden_compra.recibir', 'orden_compra.pagar']
const datosDe = (o: OpOutbox) => (o.datos ?? {}) as Record<string, unknown>

/** Une lo que dice el servidor (caché de `sync_pull`) con lo que este teléfono aún no sube. */
export function construirVista(orden: Fila, outbox: OpOutbox[]): VistaOrden {
  const propias = outbox.filter((o) => TIPOS_POSTERIORES.includes(o.tipo) && datosDe(o)['orden_id'] === orden.id)
  const recibidoEnOutbox = new Map<string, number>()
  let pagadoOutbox = 0
  for (const o of propias) {
    if (o.tipo === 'orden_compra.recibir') {
      const rec = (datosDe(o)['recepcion'] ?? {}) as Record<string, unknown>
      for (const it of fila(rec['items'])) {
        const k = String(it['orden_item_id'])
        recibidoEnOutbox.set(k, (recibidoEnOutbox.get(k) ?? 0) + mil(it['cantidad']))
      }
    } else {
      for (const p of fila(datosDe(o)['pagos'])) pagadoOutbox += centavos(p['valor'])
    }
  }
  const items = fila(orden['items']).map((it): ItemVista => {
    const pedido = mil(it['cantidad'])
    const recibido = mil(it['cantidad_recibida'])
    const enOutbox = recibidoEnOutbox.get(it.id) ?? 0
    return {
      id: it.id,
      articuloId: String(it['articulo_id'] ?? ''),
      pedido: pedido / 1000,
      recibido: recibido / 1000,
      enOutbox: enOutbox / 1000,
      pendiente: Math.max(0, pedido - recibido - enOutbox) / 1000,
      costo: numero(it['costo_unitario']),
    }
  })
  const pagado = fila(orden['pagos']).reduce((s, p) => s + (p['direccion'] === 'reembolso' ? 0 : centavos(p['valor'])), 0)
  const total = centavos(orden['total'])
  return {
    id: orden.id,
    estado: String(orden['estado'] ?? ''),
    modalidad: String(orden['modalidad'] ?? ''),
    proveedorId: String(orden['proveedor_id'] ?? ''),
    fecha: String(orden['fecha'] ?? ''),
    total: total / 100,
    pagado: pagado / 100,
    pagadoEnOutbox: pagadoOutbox / 100,
    saldo: (total - pagado - pagadoOutbox) / 100,
    items,
    tieneRecepciones: fila(orden['recepciones']).length > 0,
    opsSinSubir: propias.length,
    ordenSinSubir:
      Boolean(orden._pendiente) ||
      outbox.some((o) => o.tipo === 'orden_compra.registrar' && ((datosDe(o)['orden'] ?? {}) as Record<string, unknown>)['id'] === orden.id),
  }
}

export interface Acciones {
  recibir: boolean
  pagar: boolean
  cancelar: boolean
}

/**
 * Qué se ofrece sobre la orden. Cancelar solo si es `pedida`, sin recepciones (RN-COM-03) y sin operaciones sin subir en
 * este teléfono (D-018: si no, al subir llegaría un `E_ESTADO`). La apertura no admite nada (RN-COM-04).
 */
export function acciones(v: VistaOrden): Acciones {
  const apertura = v.modalidad === 'apertura'
  if (v.ordenSinSubir) return { recibir: false, pagar: false, cancelar: false }
  return {
    recibir: !apertura && (v.estado === 'pedida' || v.estado === 'recibida_parcial') && v.items.some((i) => i.pendiente > 0),
    pagar: !apertura && v.estado !== 'cancelada' && v.saldo > 0,
    cancelar: !apertura && v.estado === 'pedida' && !v.tieneRecepciones && v.opsSinSubir === 0,
  }
}

// --- Recibir --------------------------------------------------------------------------------------------------------

export interface LineaRecepcion {
  cantidad: string
  lote: string
  vencimiento: string
}

export interface FormRecepcion {
  fecha: string
  /** Por `id` del ítem de la orden. */
  lineas: Record<string, LineaRecepcion>
}

export interface ErroresRecepcion {
  general?: string
  fecha?: string
  lineas?: Record<string, { cantidad?: string; vencimiento?: string }>
}

export type InfoArticuloRecepcion = Record<string, { controla_vencimiento?: boolean } | undefined>

export const formRecepcionVacio = (v: VistaOrden, hoy: string): FormRecepcion => ({
  fecha: hoy,
  lineas: Object.fromEntries(v.items.filter((i) => i.pendiente > 0).map((i) => [i.id, { cantidad: '', lote: '', vencimiento: '' }])),
})

/** Líneas con cantidad escrita de ítems que aún se pueden recibir: lo agotado mientras el panel estaba abierto se ignora. */
const llenas = (f: FormRecepcion, v: VistaOrden) =>
  Object.entries(f.lineas).filter(([itemId, l]) => l.cantidad.trim() !== '' && v.items.some((i) => i.id === itemId && i.pendiente > 0))

export function validarRecepcion(f: FormRecepcion, v: VistaOrden, articulos: InfoArticuloRecepcion, hoy: string): ErroresRecepcion {
  const errores: ErroresRecepcion = {}
  if (!f.fecha) errores.fecha = 'Elige la fecha en que recibiste.'
  else if (f.fecha > hoy) errores.fecha = 'La fecha no puede ser futura.'
  const lineas = llenas(f, v)
  if (lineas.length === 0) errores.general = 'Escribe la cantidad que recibiste de al menos un artículo.'
  const porLinea: NonNullable<ErroresRecepcion['lineas']> = {}
  for (const [itemId, l] of lineas) {
    const item = v.items.find((i) => i.id === itemId)! // `llenas` solo deja ítems de la orden
    const e: { cantidad?: string; vencimiento?: string } = {}
    const cantMil = parseMilesimas(l.cantidad)
    if (cantMil === null) e.cantidad = 'La cantidad debe ser un número mayor que cero (hasta 3 decimales).'
    else if (cantMil > Math.round(item.pendiente * 1000)) e.cantidad = `Solo faltan ${formatCantidad(item.pendiente)} por recibir.`
    if (articulos[item.articuloId]?.controla_vencimiento && !l.vencimiento) e.vencimiento = 'Escribe la fecha de vencimiento.'
    if (Object.keys(e).length > 0) porLinea[itemId] = e
  }
  if (Object.keys(porLinea).length > 0) errores.lineas = porLinea
  return errores
}

export interface DatosRecibir {
  orden_id: string
  recepcion: {
    id: string
    fecha: string
    items: Array<{ id: string; orden_item_id: string; cantidad: number; lote_codigo?: string; fecha_vencimiento?: string }>
  }
}

/** Payload de `orden_compra.recibir` (formulario ya validado): solo las líneas con cantidad. */
export function armarRecepcion(f: FormRecepcion, v: VistaOrden, nuevoId: () => string): DatosRecibir {
  return {
    orden_id: v.id,
    recepcion: {
      id: nuevoId(),
      fecha: f.fecha,
      items: llenas(f, v).map(([itemId, l]) => {
        const lote = l.lote.trim()
        return {
          id: nuevoId(),
          orden_item_id: itemId,
          cantidad: (parseMilesimas(l.cantidad) ?? 0) / 1000,
          ...(lote ? { lote_codigo: lote } : {}),
          ...(l.vencimiento ? { fecha_vencimiento: l.vencimiento } : {}),
        }
      }),
    },
  }
}

// --- Pagar ----------------------------------------------------------------------------------------------------------

export interface FormPago {
  valor: string
  medio: string
  fecha: string
}

export interface ErroresPago {
  valor?: string
  medio?: string
  fecha?: string
}

export function validarPago(f: FormPago, v: VistaOrden, hoy: string): ErroresPago {
  const errores: ErroresPago = {}
  if (!f.valor.trim()) errores.valor = 'Escribe el valor del pago.'
  else {
    const valor = parseValor(f.valor)
    if (valor === null) errores.valor = 'El valor debe ser un número entero en pesos, sin decimales.'
    else if (valor <= 0) errores.valor = 'El valor debe ser mayor que cero.'
    else if (valor * 100 > Math.round(v.saldo * 100)) errores.valor = 'El pago no puede superar el saldo de la orden.'
  }
  if (!MEDIOS_PAGO.some((m) => m.valor === f.medio)) errores.medio = 'Elige el medio de pago.'
  if (!f.fecha) errores.fecha = 'Elige la fecha del pago.'
  else if (f.fecha > hoy) errores.fecha = 'La fecha no puede ser futura.'
  return errores
}

export interface DatosPagar {
  orden_id: string
  pagos: Array<{ id: string; medio: string; valor: number; fecha: string }>
}

export function armarPago(f: FormPago, v: VistaOrden, nuevoId: () => string): DatosPagar {
  return { orden_id: v.id, pagos: [{ id: nuevoId(), medio: f.medio, valor: parseValor(f.valor) ?? 0, fecha: f.fecha }] }
}

// --- Cancelar -------------------------------------------------------------------------------------------------------

export function validarMotivo(motivo: string): string | undefined {
  return motivo.trim() ? undefined : 'Escribe el motivo de la cancelación.'
}

export interface DatosCancelar {
  orden_id: string
  motivo: string
}

export const armarCancelacion = (v: VistaOrden, motivo: string): DatosCancelar => ({ orden_id: v.id, motivo: motivo.trim() })

// --- Fila local tras aplicar la op en línea -------------------------------------------------------------------------
// `sync_pull` la pisa luego con lo del servidor. Las ops posteriores no marcan `_pendiente` la orden (PLAN §4.3).

export interface ResultadoRecibir {
  recepcion_id?: string
  estado?: string
  recibido?: Array<{ orden_item_id: string; cantidad_recibida: number }>
}

export function ordenTrasRecibir(orden: Fila, d: DatosRecibir, r: ResultadoRecibir | undefined): Fila {
  const recibido = new Map((r?.recibido ?? []).map((x) => [x.orden_item_id, x.cantidad_recibida]))
  const sumaPropia = new Map<string, number>()
  for (const it of d.recepcion.items) sumaPropia.set(it.orden_item_id, (sumaPropia.get(it.orden_item_id) ?? 0) + mil(it.cantidad))
  const items: Fila[] = fila(orden['items']).map((it) => ({
    ...it,
    cantidad_recibida: recibido.get(it.id) ?? (mil(it['cantidad_recibida']) + (sumaPropia.get(it.id) ?? 0)) / 1000,
  }))
  const completa = items.every((it) => mil(it['cantidad_recibida']) >= mil(it['cantidad']))
  return {
    ...orden,
    estado: r?.estado ?? (completa ? 'recibida' : 'recibida_parcial'),
    items,
    recepciones: [
      ...fila(orden['recepciones']),
      { id: r?.recepcion_id ?? d.recepcion.id, orden_id: orden.id, fecha: d.recepcion.fecha, items: d.recepcion.items.map((it) => ({ ...it, recepcion_id: d.recepcion.id })) },
    ],
  }
}

export function ordenTrasPagar(orden: Fila, d: DatosPagar): Fila {
  return { ...orden, pagos: [...fila(orden['pagos']), ...d.pagos.map((p) => ({ ...p, orden_compra_id: orden.id, direccion: 'pago' }))] }
}

export const ordenTrasCancelar = (orden: Fila): Fila => ({ ...orden, estado: 'cancelada' })

// --- Lista y lectura en vivo ----------------------------------------------------------------------------------------

/** La más reciente primero; sin las borradas. */
export function ordenesOrdenadas(ordenes: Fila[]): Fila[] {
  return ordenes
    .filter((o) => !o['deleted_at'])
    .sort((a, b) => String(b['fecha'] ?? '').localeCompare(String(a['fecha'] ?? '')) || b.id.localeCompare(a.id))
}

export const ETIQUETA_ESTADO: Record<string, { texto: string; tono: 'neutro' | 'acento' | 'advertencia' | 'peligro' | 'exito' }> = {
  borrador: { texto: 'Borrador', tono: 'neutro' },
  pedida: { texto: 'Pedida', tono: 'acento' },
  recibida_parcial: { texto: 'Recibida a medias', tono: 'advertencia' },
  recibida: { texto: 'Recibida', tono: 'exito' },
  cancelada: { texto: 'Cancelada', tono: 'peligro' },
}

export type CargaOrdenes = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; ordenes: Fila[]; outbox: OpOutbox[] }

/** Órdenes y operaciones sin subir, en vivo desde Dexie: funciona sin conexión. */
export function useOrdenes(db: CaminoDB): CargaOrdenes {
  const [carga, setCarga] = useState<CargaOrdenes>({ fase: 'cargando' })
  useEffect(() => {
    const sub = liveQuery(async () => ({ ordenes: await db.ordenes_compra.toArray(), outbox: await db.outbox.toArray() })).subscribe({
      next: (v) => setCarga({ fase: 'listo', ...v }),
      error: () => setCarga({ fase: 'error' }),
    })
    return () => sub.unsubscribe()
  }, [db])
  return carga
}
