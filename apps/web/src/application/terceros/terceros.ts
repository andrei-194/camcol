// Lógica de terceros para la UI: búsqueda local, validación del formulario y armado de la op `tercero.crear`
// (PLAN §4.3). El servidor revalida todo (regla 3); esto solo da mensajes rápidos, también sin señal.
import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import type { CaminoDB, Tercero } from '../../infra/db/db'

export type FiltroRol = 'todos' | 'cliente' | 'proveedor'

export function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}
const soloDigitos = (t: unknown) => String(t ?? '').replace(/\D/g, '')

/** ¿El tercero coincide con lo escrito? Nombre, teléfono o documento, sin tildes ni mayúsculas; vacío coincide con todos. */
export function coincideTercero(t: Tercero, texto: string): boolean {
  const q = normalizar(texto)
  const d = soloDigitos(texto)
  if (!q) return true
  if (normalizar(String(t['nombre'] ?? '')).includes(q)) return true
  if (normalizar(String(t['numero_documento'] ?? '')).includes(q)) return true
  if (normalizar(String(t['telefono'] ?? '')).includes(q)) return true
  return d.length > 0 && (soloDigitos(t['telefono']).includes(d) || soloDigitos(t['numero_documento']).includes(d))
}

/** Búsqueda instantánea por nombre, teléfono o documento (sin tildes ni mayúsculas) y filtro por rol. */
export function filtrarTerceros(todos: Tercero[], texto: string, rol: FiltroRol): Tercero[] {
  return todos
    .filter((t) => !t['deleted_at']) // los borrados no salen en listas ni búsquedas (RF-TER-06)
    .filter((t) => rol === 'todos' || (t.roles ?? []).includes(rol))
    .filter((t) => coincideTercero(t, texto))
    .sort((a, b) => String(a['nombre'] ?? '').localeCompare(String(b['nombre'] ?? ''), 'es'))
}

export type CargaTerceros = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; terceros: Tercero[] }

/** Todos los terceros locales, vivos: se actualizan solos cuando cambia Dexie (pull o captura local). */
export function useTerceros(db: CaminoDB): CargaTerceros {
  const [carga, setCarga] = useState<CargaTerceros>({ fase: 'cargando' })
  useEffect(() => {
    const sub = liveQuery(() => db.terceros.toArray()).subscribe({
      next: (terceros) => setCarga({ fase: 'listo', terceros }),
      error: () => setCarga({ fase: 'error' }),
    })
    return () => sub.unsubscribe()
  }, [db])
  return carga
}

export type RolForm = '' | 'cliente' | 'proveedor' | 'ambos'
export interface FormTercero {
  rol: RolForm
  nombre: string
  telefono: string
  tipo_documento: string
  numero_documento: string
  municipio: string
  vereda: string
  direccion: string
  latitud: string
  longitud: string
  productos_ofrecidos: string
  notas: string
  consentimiento: boolean
}

export const FORM_VACIO: FormTercero = {
  rol: '',
  nombre: '',
  telefono: '',
  tipo_documento: 'CC',
  numero_documento: '',
  municipio: '',
  vereda: '',
  direccion: '',
  latitud: '',
  longitud: '',
  productos_ofrecidos: '',
  notas: '',
  consentimiento: false,
}

export type ErroresForm = Partial<Record<keyof FormTercero, string>>

export const esCliente = (r: RolForm) => r === 'cliente' || r === 'ambos'
export const esProveedor = (r: RolForm) => r === 'proveedor' || r === 'ambos'

function numero(t: string): number | null {
  const v = t.trim().replace(',', '.')
  if (v === '') return null
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN
}

export function validarForm(f: FormTercero): ErroresForm {
  const e: ErroresForm = {}
  if (!f.nombre.trim()) e.nombre = 'Escribe el nombre.'
  if (!f.rol) e.rol = 'Elige si es cliente, proveedor o ambos.'
  if (f.telefono.trim()) {
    const d = soloDigitos(f.telefono)
    if (/[a-zA-Z]/.test(f.telefono) || d.length < 7 || d.length > 15) e.telefono = 'El teléfono debe tener entre 7 y 15 dígitos.'
  }
  const lat = numero(f.latitud)
  const lng = numero(f.longitud)
  if (lat !== null && (Number.isNaN(lat) || lat < -90 || lat > 90)) e.latitud = 'La latitud debe estar entre -90 y 90.'
  if (lng !== null && (Number.isNaN(lng) || lng < -180 || lng > 180)) e.longitud = 'La longitud debe estar entre -180 y 180.'
  if ((lat === null) !== (lng === null) && !e.latitud && !e.longitud) e.longitud = 'Escribe latitud y longitud, o ninguna.'
  if (esCliente(f.rol) && !f.consentimiento) e.consentimiento = 'El consentimiento de datos es obligatorio para clientes.'
  return e
}

const opc = (t: string) => (t.trim() ? t.trim() : undefined)

/** Payload de `tercero.crear` (PLAN §4.3). `id` lo crea el cliente para poder ligar la foto. */
export function armarDatos(f: FormTercero, id: string, ahora: Date): Record<string, unknown> {
  const cliente = esCliente(f.rol)
  const doc = opc(f.numero_documento)
  return {
    id,
    nombre: f.nombre.trim(),
    es_cliente: cliente,
    es_proveedor: esProveedor(f.rol),
    telefono: f.telefono.trim() ? soloDigitos(f.telefono) : undefined,
    tipo_documento: doc ? f.tipo_documento : undefined,
    numero_documento: doc,
    municipio: opc(f.municipio),
    vereda: opc(f.vereda),
    direccion: opc(f.direccion),
    latitud: numero(f.latitud) ?? undefined,
    longitud: numero(f.longitud) ?? undefined,
    productos_ofrecidos: esProveedor(f.rol) ? opc(f.productos_ofrecidos) : undefined,
    notas: opc(f.notas),
    ...(cliente ? { consentimiento_datos: true, consentimiento_en: ahora.toISOString() } : {}),
  }
}

/** Fila local provisional (se muestra con ⏳ hasta que la op se aplique). */
export function filaLocal(datos: Record<string, unknown>): Tercero {
  const roles: Array<'cliente' | 'proveedor'> = []
  if (datos['es_cliente']) roles.push('cliente')
  if (datos['es_proveedor']) roles.push('proveedor')
  return { ...(datos as { id: string }), roles }
}

const textoDe = (v: unknown) => String(v ?? '')

/** Formulario de edición con lo que el tercero ya tiene (RF-TER-06). */
export function formDeTercero(t: Tercero): FormTercero {
  const cliente = !!t['es_cliente'] || (t.roles ?? []).includes('cliente')
  const proveedor = !!t['es_proveedor'] || (t.roles ?? []).includes('proveedor')
  return {
    rol: cliente && proveedor ? 'ambos' : cliente ? 'cliente' : proveedor ? 'proveedor' : '',
    nombre: textoDe(t['nombre']),
    telefono: textoDe(t['telefono']),
    tipo_documento: textoDe(t['tipo_documento']) || 'CC',
    numero_documento: textoDe(t['numero_documento']),
    municipio: textoDe(t['municipio']),
    vereda: textoDe(t['vereda']),
    direccion: textoDe(t['direccion']),
    latitud: textoDe(t['latitud']),
    longitud: textoDe(t['longitud']),
    productos_ofrecidos: textoDe(t['productos_ofrecidos']),
    notas: textoDe(t['notas']),
    consentimiento: !!t['consentimiento_datos'],
  }
}

/**
 * Columnas que el usuario cambió, y solo esas (E19): un celular con datos viejos no pisa lo que otro socio cambió.
 * El consentimiento solo viaja al concederlo; nunca se baja ni se borra, ni al quitar el rol cliente.
 */
export function cambiosTercero(original: Tercero, form: FormTercero, ahora: Date): Record<string, unknown> {
  const actual = formDeTercero(original)
  const cambios: Record<string, unknown> = {}
  const texto = (campo: 'nombre' | 'municipio' | 'vereda' | 'direccion' | 'notas', vacioNull: boolean) => {
    const nuevo = form[campo].trim()
    if (nuevo !== actual[campo].trim()) cambios[campo] = nuevo === '' && vacioNull ? null : nuevo
  }
  texto('nombre', false)
  texto('municipio', true)
  texto('vereda', true)
  texto('direccion', true)
  texto('notas', true)

  const tel = soloDigitos(form.telefono)
  if (tel !== soloDigitos(actual.telefono)) cambios['telefono'] = tel === '' ? null : tel

  const doc = form.numero_documento.trim()
  if (doc !== actual.numero_documento.trim() || (doc !== '' && form.tipo_documento !== actual.tipo_documento)) {
    cambios['numero_documento'] = doc === '' ? null : doc
    cambios['tipo_documento'] = doc === '' ? null : form.tipo_documento
  }

  const lat = numero(form.latitud)
  const lng = numero(form.longitud)
  if (lat !== numero(actual.latitud)) cambios['latitud'] = lat
  if (lng !== numero(actual.longitud)) cambios['longitud'] = lng

  if (esProveedor(form.rol)) {
    const prod = form.productos_ofrecidos.trim()
    if (prod !== actual.productos_ofrecidos.trim()) cambios['productos_ofrecidos'] = prod === '' ? null : prod
  }

  if (esCliente(form.rol) !== esCliente(actual.rol)) cambios['es_cliente'] = esCliente(form.rol)
  if (esProveedor(form.rol) !== esProveedor(actual.rol)) cambios['es_proveedor'] = esProveedor(form.rol)
  if (esCliente(form.rol) && form.consentimiento && !original['consentimiento_datos']) {
    cambios['consentimiento_datos'] = true
    cambios['consentimiento_en'] = ahora.toISOString()
  }
  return cambios
}

/** Lo que el servidor ya aceptó, para reflejarlo en el teléfono sin esperar al pull: las columnas y, si cambiaron, los roles. */
export function parcheLocal(original: Tercero, cambios: Record<string, unknown>): Record<string, unknown> {
  const parche = { ...cambios }
  if ('es_cliente' in cambios || 'es_proveedor' in cambios) {
    const antes = formDeTercero(original).rol
    const cliente = 'es_cliente' in cambios ? !!cambios['es_cliente'] : esCliente(antes)
    const proveedor = 'es_proveedor' in cambios ? !!cambios['es_proveedor'] : esProveedor(antes)
    parche['roles'] = [...(cliente ? ['cliente'] : []), ...(proveedor ? ['proveedor'] : [])]
  }
  return parche
}
