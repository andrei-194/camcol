// Lógica de «Nuevo pedido» (T-M4-02, CAM-56, D-022): validación, vista previa de precios y totales, y armado del payload
// de `pedido_venta.crear` (0010). El servidor decide precios, impuestos y totales; esto solo da la vista previa (regla 3).
import { precioPara, type CatalogoPrecios } from '../../domain/pricing/pricing'
import { calcularTotales, precioConDescuento, validarDescuento, type Totales } from '../../domain/totals'
import type { Fila } from '../../infra/db/db'
import { formatCOP } from '../../lib/formato'
import { parseCantidad } from '../compras/compras'
import { parseValor } from '../gastos/gastos'
import { FORM_VACIO, armarDatos, filaLocal } from '../terceros/terceros'

export type Origen = 'whatsapp' | 'web' | 'manual'
export type Entrega = 'transportadora' | 'propia' | 'recoge'
export type Resolucion = { tipo: 'usar_existente'; tercero_id: string } | { tipo: 'crear_igual' }

export interface LineaPedido {
  articuloId: string
  cantidad: string
  descuentoPct: string
}
export interface ClienteNuevoForm {
  nombre: string
  telefono: string
  consentimiento: boolean
}
export interface FormPedido {
  clienteId: string
  clienteNuevo: ClienteNuevoForm | null
  lineas: LineaPedido[]
  origen: Origen
  referencia: string
  entregaTipo: Entrega
  direccionEntrega: string
  municipioEntrega: string
  envioCobrado: string
  envioCosto: string
  descuentoValor: string
  fechaEstimada: string
  notas: string
}

/** Lo que la vista previa necesita del catálogo: precios por lista, lista del cliente y tasa de impuesto por artículo. */
export interface ContextoPedido {
  catalogo: CatalogoPrecios
  listaClienteId: string | null
  tasas: Record<string, number>
}

export const formVacio = (): FormPedido => ({
  clienteId: '',
  clienteNuevo: null,
  lineas: [],
  origen: 'whatsapp',
  referencia: '',
  entregaTipo: 'transportadora',
  direccionEntrega: '',
  municipioEntrega: '',
  envioCobrado: '',
  envioCosto: '',
  descuentoValor: '',
  fechaEstimada: '',
  notas: '',
})

/** Un toque agrega el artículo con cantidad 1; otro toque sobre el mismo suma 1 (RNF-UX-05). */
export function agregarArticulo(f: FormPedido, articuloId: string): FormPedido {
  const i = f.lineas.findIndex((l) => l.articuloId === articuloId)
  if (i < 0) return { ...f, lineas: [...f.lineas, { articuloId, cantidad: '1', descuentoPct: '' }] }
  return {
    ...f,
    lineas: f.lineas.map((l, j) => (j === i ? { ...l, cantidad: String((parseCantidad(l.cantidad) ?? 0) + 1).replace('.', ',') } : l)),
  }
}

const opc = (t: string) => (t.trim() ? t.trim() : undefined)
export const pesos = (t: string) => (t.trim() === '' ? 0 : parseValor(t))

/** Descuento del ítem en %, 0 si está vacío; null si no es un número entre 0 y 100. */
export function parseDescuento(t: string): number | null {
  if (t.trim() === '') return 0
  const v = t.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null
  const n = Number(v)
  return n >= 0 && n <= 100 ? n : null
}

/** Precio de lista de la línea (vista previa de `precio_para`); null si falta cantidad válida o no hay precio. */
export function precioLinea(ctx: ContextoPedido, l: LineaPedido): number | null {
  const cantidad = parseCantidad(l.cantidad)
  if (cantidad === null) return null
  return precioPara(ctx.catalogo, l.articuloId, ctx.listaClienteId, cantidad)
}

/** Precio pactado de la línea (con el descuento del ítem); null si no hay precio de lista o el descuento es inválido. */
export function precioPactado(ctx: ContextoPedido, l: LineaPedido): number | null {
  const lista = precioLinea(ctx, l)
  const pct = parseDescuento(l.descuentoPct)
  return lista === null || pct === null ? null : precioConDescuento(lista, pct)
}

/** Totales de la vista previa: la misma cuenta que el servidor (`calcularTotales`); ignora las líneas sin precio o cantidad. */
export function totalesPedido(f: FormPedido, ctx: ContextoPedido): Totales {
  const items = f.lineas.flatMap((l) => {
    const cantidad = parseCantidad(l.cantidad)
    const precio = precioPactado(ctx, l)
    return cantidad === null || precio === null ? [] : [{ cantidad, precioUnitario: precio, tasaImpuesto: ctx.tasas[l.articuloId] ?? 0 }]
  })
  return calcularTotales({ items, descuentoValor: pesos(f.descuentoValor) ?? 0, envioCobrado: pesos(f.envioCobrado) ?? 0 })
}

export interface ErroresLineaPedido {
  cantidad?: string
  descuento?: string
  precio?: string
}
export interface ErroresPedido {
  cliente?: string
  nombreCliente?: string
  telefonoCliente?: string
  consentimiento?: string
  items?: string
  lineas?: Array<ErroresLineaPedido | undefined>
  descuentoValor?: string
  envioCobrado?: string
  envioCosto?: string
  fechaEstimada?: string
}

const MSG_PESOS = 'Escribe un valor en pesos, sin decimales.'

export function validarPedido(f: FormPedido, ctx: ContextoPedido, hoy: string): ErroresPedido {
  const e: ErroresPedido = {}
  if (f.clienteNuevo) {
    const n = f.clienteNuevo
    if (!n.nombre.trim()) e.nombreCliente = 'Escribe el nombre del cliente.'
    const d = n.telefono.replace(/\D/g, '')
    if (/[a-zA-Z]/.test(n.telefono) || d.length < 7 || d.length > 15) e.telefonoCliente = 'El teléfono debe tener entre 7 y 15 dígitos.'
    if (!n.consentimiento) e.consentimiento = 'El consentimiento de datos es obligatorio para clientes.'
  } else if (!f.clienteId) e.cliente = 'Elige un cliente o crea uno nuevo.'

  if (f.lineas.length === 0) e.items = 'Agrega al menos un artículo.'
  const lineas = f.lineas.map((l): ErroresLineaPedido | undefined => {
    const err: ErroresLineaPedido = {}
    if (parseCantidad(l.cantidad) === null) err.cantidad = 'La cantidad debe ser mayor que cero.'
    if (parseDescuento(l.descuentoPct) === null) err.descuento = 'El descuento va de 0 a 100 %.'
    if (!err.cantidad && precioLinea(ctx, l) === null) err.precio = 'Este artículo no tiene precio.'
    return Object.keys(err).length > 0 ? err : undefined
  })
  if (lineas.some(Boolean)) e.lineas = lineas

  const descuento = pesos(f.descuentoValor)
  if (descuento === null) e.descuentoValor = MSG_PESOS
  else if (validarDescuento(totalesPedido(f, ctx))) e.descuentoValor = 'El descuento no puede superar el subtotal.'
  if (pesos(f.envioCobrado) === null) e.envioCobrado = MSG_PESOS
  if (pesos(f.envioCosto) === null) e.envioCosto = MSG_PESOS
  if (f.fechaEstimada.trim()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fechaEstimada)) e.fechaEstimada = 'Elige una fecha válida.'
    else if (f.fechaEstimada < hoy) e.fechaEstimada = 'La fecha estimada no puede ser anterior a hoy.'
  }
  return e
}

export interface DatosPedido {
  pedido: Record<string, unknown>
  cliente_nuevo: Record<string, unknown> | null
  items: Array<Record<string, unknown>>
}

/**
 * Payload de `pedido_venta.crear` (PLAN §4.3, 0010). No lleva subtotal, impuestos, total ni tasa: los fija el servidor.
 * `precio_lista` y `precio_unitario` son la vista previa; si difieren de los vigentes el servidor avisa `PRECIO_CAMBIO`.
 */
export function armarDatosPedido(f: FormPedido, ctx: ContextoPedido, nuevoId: () => string, ahora: Date): DatosPedido {
  const pedido: Record<string, unknown> = {
    id: nuevoId(),
    ...(f.clienteNuevo ? {} : { cliente_id: f.clienteId }),
    origen: f.origen,
    referencia_origen: opc(f.referencia),
    entrega_tipo: f.entregaTipo,
    direccion_entrega: opc(f.direccionEntrega),
    municipio_entrega: opc(f.municipioEntrega),
    envio_cobrado: pesos(f.envioCobrado) ?? 0,
    envio_costo: pesos(f.envioCosto) ?? 0,
    descuento_valor: pesos(f.descuentoValor) ?? 0,
    fecha_entrega_estimada: opc(f.fechaEstimada),
    notas: opc(f.notas),
  }
  for (const k of Object.keys(pedido)) if (pedido[k] === undefined) delete pedido[k]
  const items = f.lineas.map((l) => ({
    id: nuevoId(),
    articulo_id: l.articuloId,
    cantidad: parseCantidad(l.cantidad) ?? 0,
    precio_lista: precioLinea(ctx, l) ?? 0,
    descuento_pct: parseDescuento(l.descuentoPct) ?? 0,
    precio_unitario: precioPactado(ctx, l) ?? 0,
  }))
  const n = f.clienteNuevo
  const cliente_nuevo = n
    ? armarDatos({ ...FORM_VACIO, rol: 'cliente', nombre: n.nombre, telefono: n.telefono, consentimiento: true }, nuevoId(), ahora)
    : null
  return { pedido, cliente_nuevo, items }
}

/** La decisión sobre un posible duplicado del cliente nuevo viaja dentro de `cliente_nuevo` (0010); el resto no cambia. */
export function conResolucion(d: DatosPedido, resolucion: Resolucion): DatosPedido {
  return { ...d, cliente_nuevo: { ...(d.cliente_nuevo ?? {}), resolucion } }
}

/** Resultado de `pedido_venta.crear` que usa la pantalla (0010). */
export interface ResultadoPedido {
  pedido_id: string
  cliente_id?: string
  estado?: string
  subtotal?: number
  impuestos?: number
  total?: number
  item_ids?: string[]
  advertencias?: unknown[]
}

/**
 * Fila local con la forma del pull (ítems y pagos embebidos), para ver el pedido al instante; el pull la reconcilia.
 * Lleva `fecha` (Dexie la indexa) y NO `updated_at` (si no, el pull no podría sobrescribirla). Los precios de los ítems
 * son los vigentes que avisó el servidor (`PRECIO_CAMBIO`), no los de la vista previa.
 */
export function filaLocalPedido(d: DatosPedido, r: ResultadoPedido, ahora: Date): Fila {
  const avisos = (Array.isArray(r.advertencias) ? r.advertencias : []).filter(
    (a): a is Record<string, unknown> => !!a && typeof a === 'object' && (a as Record<string, unknown>)['codigo'] === 'PRECIO_CAMBIO',
  )
  const items = d.items.map((it, i) => {
    const item: Record<string, unknown> = { ...it, id: r.item_ids?.[i] ?? it['id'], pedido_id: r.pedido_id }
    for (const a of avisos) {
      if (a['item'] !== i || typeof a['precio_actual'] !== 'number') continue
      if (a['campo'] === 'precio_unitario') item['precio_unitario'] = a['precio_actual']
      else if (a['campo'] === 'precio_lista') {
        item['precio_lista'] = a['precio_actual']
        item['precio_unitario'] = precioConDescuento(a['precio_actual'], Number(item['descuento_pct']) || 0)
      }
    }
    return item
  })
  return {
    ...d.pedido,
    id: r.pedido_id,
    cliente_id: r.cliente_id ?? (d.pedido['cliente_id'] as string | undefined),
    estado: r.estado ?? 'recibido',
    fecha: ahora.toISOString(),
    subtotal: r.subtotal,
    impuestos: r.impuestos,
    total: r.total,
    items,
    pagos: [],
  }
}

/** El cliente que el servidor creó con el pedido, para tenerlo ya en el teléfono; null si se usó uno existente. */
export function terceroNuevoLocal(d: DatosPedido, r: ResultadoPedido): Fila | null {
  const n = d.cliente_nuevo
  if (!n || r.cliente_id !== n['id']) return null
  return filaLocal(n)
}

/** Advertencias del servidor (E5, RN-PRE-02) en lenguaje claro. Ignora lo que no conoce. */
export function textoAdvertencias(adv: unknown, nombres: Record<string, string>): string[] {
  if (!Array.isArray(adv)) return []
  const salida: string[] = []
  for (const a of adv) {
    if (!a || typeof a !== 'object') continue
    const x = a as Record<string, unknown>
    const nombre = nombres[String(x['articulo_id'])] ?? 'Un artículo'
    if (x['codigo'] === 'STOCK') salida.push(`${nombre}: pediste ${String(x['requerido'])} y hay ${String(x['disponible'])} en stock. El pedido se creó igual.`)
    else if (x['codigo'] === 'PRECIO_CAMBIO' && typeof x['precio_actual'] === 'number') {
      salida.push(`El precio de ${nombre} cambió: se usó ${formatCOP(x['precio_actual'])}.`)
    }
  }
  return salida
}
