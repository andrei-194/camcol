// Lógica del detalle del pedido de venta (T-M4-05a, CAM-58): vista, acciones por estado, validación, armado de las ops
// de T-M1-20 (`pedido_venta.cambiar_estado`, `.editar_items`, `.editar_envio`) y de `pago.cobrar` (T-M4-06), y filas locales tras aplicarlas.
// El servidor decide estado, precios, totales y stock (regla 3); aquí solo se prepara y se muestra.
import { cobradoNeto, saldoPedido, validarCobro as validarTopeCobro, type PagoPedido } from '../../domain/totals'
import type { Fila } from '../../infra/db/db'
import { parseCantidad } from '../compras/compras'
import { parseValor } from '../gastos/gastos'
import type { Entrega } from './pedido'
import { parseDescuento, pesos } from './pedido'
import { ETIQUETA_ESTADO_VENTA } from './lista'

const texto = (v: unknown) => (typeof v === 'string' ? v : '')
const numero = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const filas = (v: unknown): Fila[] => (Array.isArray(v) ? v.filter((x): x is Fila => !!x && typeof x === 'object') : [])
const aPesos = (n: number) => (n === 0 ? '' : new Intl.NumberFormat('es-CO').format(n))
const aCantidad = (n: number) => String(n).replace('.', ',')

export interface ItemVista {
  id: string
  articuloId: string
  cantidad: number
  descuentoPct: number
  precioUnitario: number | null
  /** `cantidad · precio_unitario` a centavos; null si el ítem aún no trae precio (recién editado, antes del pull). */
  subtotal: number | null
}
export interface CobroVista {
  id: string
  direccion: 'cobro' | 'reembolso'
  valor: number
  medio: string
  fecha: string
}
export interface VistaPedido {
  id: string
  estado: string
  clienteId: string
  fecha: string
  subtotal: number
  descuentoValor: number
  impuestos: number
  envioCobrado: number
  envioCosto: number
  total: number
  entregaTipo: string
  transportadora: string
  guia: string
  direccion: string
  municipio: string
  notas: string
  items: ItemVista[]
  cobros: CobroVista[]
  cobrado: number
  saldo: number
  porReembolsar: number
}

export function construirVistaPedido(p: Fila): VistaPedido {
  const items = filas(p['items']).map((i): ItemVista => {
    const cantidad = numero(i['cantidad'])
    const precio = numero(i['precio_unitario'])
    return {
      id: texto(i['id']),
      articuloId: texto(i['articulo_id']),
      cantidad: cantidad ?? 0,
      descuentoPct: numero(i['descuento_pct']) ?? 0,
      precioUnitario: precio,
      subtotal: cantidad !== null && precio !== null ? Math.round(cantidad * precio * 100) / 100 : null,
    }
  })
  const cobros = filas(p['pagos'])
    .filter((g) => g['direccion'] === 'cobro' || g['direccion'] === 'reembolso')
    .map((g): CobroVista => ({
      id: texto(g['id']),
      direccion: g['direccion'] as 'cobro' | 'reembolso',
      valor: numero(g['valor']) ?? 0,
      medio: texto(g['medio']),
      fecha: texto(g['fecha']),
    }))
  const total = numero(p['total']) ?? 0
  const pagos: PagoPedido[] = cobros.map((c) => ({ direccion: c.direccion, valor: c.valor }))
  const estado = texto(p['estado'])
  const cobrado = cobradoNeto(pagos)
  return {
    id: texto(p['id']),
    estado,
    clienteId: texto(p['cliente_id']),
    fecha: texto(p['fecha']),
    subtotal: numero(p['subtotal']) ?? 0,
    descuentoValor: numero(p['descuento_valor']) ?? 0,
    impuestos: numero(p['impuestos']) ?? 0,
    envioCobrado: numero(p['envio_cobrado']) ?? 0,
    envioCosto: numero(p['envio_costo']) ?? 0,
    total,
    entregaTipo: texto(p['entrega_tipo']),
    transportadora: texto(p['transportadora']),
    guia: texto(p['guia']),
    direccion: texto(p['direccion_entrega']),
    municipio: texto(p['municipio_entrega']),
    notas: texto(p['notas']),
    items,
    cobros,
    cobrado,
    saldo: saldoPedido(total, pagos),
    porReembolsar: estado === 'cancelado' || estado === 'devuelto' ? cobrado : 0,
  }
}

export interface AccionesPedido {
  confirmar: boolean
  cancelar: boolean
  devolver: boolean
  editarItems: boolean
  /** Qué del envío se puede editar: todo, solo transportadora y guía (finalizado) o nada. */
  envio: 'todo' | 'guia' | 'nada'
  /** Registrar cobro (RN-PAG-02: solo recibido o confirmado); la pantalla además exige saldo > 0. */
  cobrar: boolean
  /** Finalizar (RN-VEN-05: además exige saldo 0); la pantalla ofrece cobrar y finalizar si falta plata. */
  finalizar: boolean
}

/** Acciones por estado (RF-VEN-05, RF-VEN-10). */
export function accionesPedido(estado: string): AccionesPedido {
  const abierto = estado === 'recibido' || estado === 'confirmado'
  return {
    confirmar: estado === 'recibido',
    cancelar: abierto,
    devolver: estado === 'finalizado',
    editarItems: abierto,
    envio: abierto ? 'todo' : estado === 'finalizado' ? 'guia' : 'nada',
    cobrar: abierto,
    finalizar: estado === 'confirmado',
  }
}

/** Lo que el servidor rechazaría al finalizar y ya se ve aquí (`E_ENVIO`); stock y pago los decide él. */
export function faltaParaFinalizar(v: VistaPedido): string | undefined {
  if (!v.entregaTipo) return 'Elige el tipo de entrega en «Editar envío» antes de finalizar.'
  if (v.entregaTipo === 'transportadora' && v.envioCosto <= 0) return 'Con transportadora hay que indicar el costo del envío en «Editar envío» antes de finalizar.'
  return undefined
}

// ---------------------------------------------------------------- estado
export const validarMotivoPedido = (m: string): string | undefined => (m.trim() ? undefined : 'Escribe el motivo.')

export interface DatosCambioEstado {
  pedido_id: string
  estado: 'confirmado' | 'finalizado' | 'cancelado' | 'devuelto'
  motivo?: string
}
/** El motivo solo viaja en cancelado y devuelto (RN-VEN-02). */
export function armarCambioEstado(pedidoId: string, estado: DatosCambioEstado['estado'], motivo = ''): DatosCambioEstado {
  const base = { pedido_id: pedidoId, estado }
  return estado === 'cancelado' || estado === 'devuelto' ? { ...base, motivo: motivo.trim() } : base
}

export function pedidoTrasEstado(actual: Fila, r: Record<string, unknown>): Fila {
  return { ...actual, estado: texto(r['estado']) || actual['estado'], total: numero(r['total']) ?? actual['total'], motivo_estado: null }
}

// ---------------------------------------------------------------- envío
export interface FormEnvio {
  transportadora: string
  guia: string
  entregaTipo: string
  envioCosto: string
  envioCobrado: string
}
export const formEnvioDe = (v: VistaPedido): FormEnvio => ({
  transportadora: v.transportadora,
  guia: v.guia,
  entregaTipo: v.entregaTipo,
  envioCosto: aPesos(v.envioCosto),
  envioCobrado: aPesos(v.envioCobrado),
})

export function validarEnvio(f: FormEnvio): { envioCosto?: string; envioCobrado?: string } {
  const e: { envioCosto?: string; envioCobrado?: string } = {}
  if (pesos(f.envioCosto) === null) e.envioCosto = 'Escribe un valor en pesos, sin decimales.'
  if (pesos(f.envioCobrado) === null) e.envioCobrado = 'Escribe un valor en pesos, sin decimales.'
  return e
}

export type DatosEnvio = { pedido_id: string } & Partial<{
  transportadora: string | null
  guia: string | null
  entrega_tipo: Entrega
  envio_costo: number
  envio_cobrado: number
}>

/** Solo lo que cambió, y solo lo que el estado deja cambiar (finalizado: transportadora y guía). Null si no hay nada. */
export function armarEdicionEnvio(v: VistaPedido, f: FormEnvio, alcance: 'todo' | 'guia'): DatosEnvio | null {
  const d: DatosEnvio = { pedido_id: v.id }
  const transp = f.transportadora.trim()
  const guia = f.guia.trim()
  if (transp !== v.transportadora.trim()) d.transportadora = transp || null
  if (guia !== v.guia.trim()) d.guia = guia || null
  if (alcance === 'todo') {
    if (f.entregaTipo !== v.entregaTipo && ['transportadora', 'propia', 'recoge'].includes(f.entregaTipo)) d.entrega_tipo = f.entregaTipo as Entrega
    const costo = pesos(f.envioCosto)
    const cobrado = pesos(f.envioCobrado)
    if (costo !== null && costo !== v.envioCosto) d.envio_costo = costo
    if (cobrado !== null && cobrado !== v.envioCobrado) d.envio_cobrado = cobrado
  }
  return Object.keys(d).length > 1 ? d : null
}

export function pedidoTrasEnvio(actual: Fila, r: Record<string, unknown>): Fila {
  return {
    ...actual,
    transportadora: r['transportadora'] ?? null,
    guia: r['guia'] ?? null,
    entrega_tipo: r['entrega_tipo'] ?? actual['entrega_tipo'],
    envio_costo: numero(r['envio_costo']) ?? actual['envio_costo'],
    envio_cobrado: numero(r['envio_cobrado']) ?? actual['envio_cobrado'],
    total: numero(r['total']) ?? actual['total'],
  }
}

// ---------------------------------------------------------------- ítems
export interface LineaEdicion {
  /** Id del ítem existente; los nuevos no lo traen. */
  id?: string
  articuloId: string
  cantidad: string
  descuentoPct: string
}
export const lineasEdicionDe = (v: VistaPedido): LineaEdicion[] =>
  v.items.map((i) => ({ id: i.id, articuloId: i.articuloId, cantidad: aCantidad(i.cantidad), descuentoPct: i.descuentoPct ? aCantidad(i.descuentoPct) : '' }))

export interface ErroresEdicionItems {
  items?: string
  lineas?: Array<{ cantidad?: string; descuento?: string } | undefined>
}
export function validarLineasEdicion(lineas: LineaEdicion[]): ErroresEdicionItems {
  const e: ErroresEdicionItems = {}
  if (lineas.length === 0) e.items = 'El pedido necesita al menos un artículo.'
  else if (new Set(lineas.map((l) => l.articuloId)).size !== lineas.length) e.items = 'Un artículo no puede estar dos veces: suma las cantidades.'
  const porLinea = lineas.map((l) => {
    const err: { cantidad?: string; descuento?: string } = {}
    if (parseCantidad(l.cantidad) === null) err.cantidad = 'La cantidad debe ser mayor que cero.'
    if (parseDescuento(l.descuentoPct) === null) err.descuento = 'El descuento va de 0 a 100 %.'
    return Object.keys(err).length > 0 ? err : undefined
  })
  if (porLinea.some(Boolean)) e.lineas = porLinea
  return e
}

export interface DatosEdicionItems {
  pedido_id: string
  items: Array<{ id?: string; articulo_id: string; cantidad: number; descuento_pct: number }>
}
/** Lista completa (reemplaza); sin precios: los pone el servidor (regla 3). */
export function armarEdicionItems(pedidoId: string, lineas: LineaEdicion[]): DatosEdicionItems {
  return {
    pedido_id: pedidoId,
    items: lineas.map((l) => ({
      ...(l.id ? { id: l.id } : {}),
      articulo_id: l.articuloId,
      cantidad: parseCantidad(l.cantidad) ?? 0,
      descuento_pct: parseDescuento(l.descuentoPct) ?? 0,
    })),
  }
}

/** Totales e ids del servidor; los ítems que siguen iguales conservan su precio y los demás lo traen con el siguiente pull. */
export function pedidoTrasItems(actual: Fila, lineas: LineaEdicion[], r: Record<string, unknown>): Fila {
  const previos = new Map(filas(actual['items']).map((i) => [texto(i['id']), i]))
  const ids = Array.isArray(r['item_ids']) ? r['item_ids'] : []
  const items = lineas.map((l, i): Fila => {
    const id = texto(ids[i]) || l.id || ''
    const previo = previos.get(id)
    const cantidad = parseCantidad(l.cantidad) ?? 0
    const pct = parseDescuento(l.descuentoPct) ?? 0
    const igual = previo && previo['articulo_id'] === l.articuloId && numero(previo['cantidad']) === cantidad && (numero(previo['descuento_pct']) ?? 0) === pct
    return igual ? previo : { id, pedido_id: actual['id'], articulo_id: l.articuloId, cantidad, descuento_pct: pct }
  })
  return {
    ...actual,
    items,
    subtotal: numero(r['subtotal']) ?? actual['subtotal'],
    impuestos: numero(r['impuestos']) ?? actual['impuestos'],
    total: numero(r['total']) ?? actual['total'],
  }
}

// ---------------------------------------------------------------- cobro (T-M4-06)
/** Medios que acepta `pago.cobrar` (0020). */
export const MEDIOS_COBRO = [
  { valor: 'efectivo', texto: 'Efectivo' },
  { valor: 'nequi', texto: 'Nequi' },
  { valor: 'daviplata', texto: 'Daviplata' },
  { valor: 'transferencia', texto: 'Transferencia' },
  { valor: 'tarjeta', texto: 'Tarjeta' },
  { valor: 'otro', texto: 'Otro' },
] as const

export interface FormCobro {
  valor: string
  medio: string
  fecha: string
  referencia: string
}
export const formCobroDe = (v: VistaPedido, hoy: string): FormCobro => ({ valor: aPesos(Math.max(0, v.saldo)), medio: 'efectivo', fecha: hoy, referencia: '' })

/** Aviso previo de sobrepago con el saldo local (RF-PAG-05); el servidor decide con `E_SOBREPAGO`. */
export function validarCobro(f: FormCobro, v: VistaPedido, hoy: string, completo = false): { valor?: string; medio?: string; fecha?: string } {
  const e: { valor?: string; medio?: string; fecha?: string } = {}
  if (!f.valor.trim()) e.valor = 'Escribe el valor del cobro.'
  else {
    const valor = parseValor(f.valor)
    if (valor === null) e.valor = 'El valor debe ser un número entero en pesos, sin decimales.'
    else if (valor <= 0) e.valor = 'El valor debe ser mayor que cero.'
    else if (validarTopeCobro(v.total, v.cobrado, valor)) e.valor = 'El cobro no puede superar el saldo del pedido.'
    else if (completo && valor < v.saldo) e.valor = 'Para finalizar hay que cobrar el saldo completo. Para un abono usa «Registrar cobro».'
  }
  if (!MEDIOS_COBRO.some((m) => m.valor === f.medio)) e.medio = 'Elige el medio del cobro.'
  if (!f.fecha) e.fecha = 'Elige la fecha del cobro.'
  else if (f.fecha > hoy) e.fecha = 'La fecha no puede ser futura.'
  return e
}

export interface DatosCobro {
  id: string
  pedido_id: string
  valor: number
  medio: string
  fecha: string
  referencia?: string
}
/** `id` lo fija la pantalla al abrir el formulario: un reintento manda el mismo pago (el servidor no lo duplica). */
export function armarCobro(pedidoId: string, f: FormCobro, id: string): DatosCobro {
  const ref = f.referencia.trim()
  return { id, pedido_id: pedidoId, valor: parseValor(f.valor) ?? 0, medio: f.medio, fecha: f.fecha, ...(ref ? { referencia: ref } : {}) }
}

export function pedidoTrasCobro(actual: Fila, d: DatosCobro, r: Record<string, unknown>): Fila {
  const pago = { id: texto(r['pago_id']) || d.id, direccion: 'cobro', pedido_venta_id: d.pedido_id, valor: d.valor, medio: d.medio, fecha: d.fecha, referencia: d.referencia ?? null }
  // El pull puede haber traído ya este mismo pago (respuesta perdida y reintento).
  return { ...actual, pagos: [...filas(actual['pagos']).filter((g) => g['id'] !== pago.id), pago] }
}

// ---------------------------------------------------------------- errores e historial
/** Rechazos del servidor (PLAN §4.3) en lenguaje claro; lo desconocido muestra el mensaje del servidor. */
export function mensajeErrorOp(codigo: string, mensaje: string): string {
  switch (codigo) {
    case 'E_ESTADO':
      return 'El pedido ya cambió de estado. Actualiza la pantalla y revisa.'
    case 'E_STOCK':
      return 'No hay stock físico suficiente para finalizar este pedido.'
    case 'E_PAGO':
      return 'El pedido no está pagado por completo.'
    case 'E_ENVIO':
      return 'Con transportadora hay que indicar el costo del envío (mayor que cero).'
    case 'E_TOTAL':
      return 'El total no puede quedar por debajo de lo ya cobrado. Si hace falta, reembolsa primero.'
    case 'E_PRECIO':
      return 'Un artículo no tiene precio en la lista del cliente ni en la pública.'
    case 'E_REF':
      return 'El pedido o un artículo ya no existe. Actualiza la pantalla.'
    case 'E_SOBREPAGO':
      return 'El cobro supera el saldo del pedido: puede que el otro socio ya cobró. La pantalla se actualizó; revisa el saldo.'
    default: {
      // El servidor antepone `CODIGO: `; el usuario no lo necesita.
      const limpio = mensaje.replace(/^[A-Z][A-Z0-9_]*:\s*/, '').trim()
      if (codigo === 'DATOS_INVALIDOS' && /descuento/i.test(limpio) && /subtotal/i.test(limpio)) {
        return 'El descuento del pedido supera el subtotal de los ítems. Baja el descuento o conserva más artículos.'
      }
      return limpio || 'No se pudo guardar. Intenta de nuevo.'
    }
  }
}

export interface EventoEstado {
  estado_anterior: string | null
  estado_nuevo: string
  motivo: string | null
}
const nombreEstado = (e: string) => ETIQUETA_ESTADO_VENTA[e]?.texto ?? e
export function textoEvento(e: EventoEstado): string {
  const cambio = e.estado_anterior ? `${nombreEstado(e.estado_anterior)} → ${nombreEstado(e.estado_nuevo)}` : nombreEstado(e.estado_nuevo)
  return e.motivo ? `${cambio} · ${e.motivo}` : cambio
}
