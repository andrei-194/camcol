import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Escrituras de terceros solo con conexión (RF-TER-06, D-009, D-021): `UPDATE` directo con RLS, como el catálogo;
 * nunca se encolan. Editar y borrar solo tocan terceros vivos (`deleted_at is null`): si el otro socio ya lo borró,
 * la fila no se encuentra y se avisa «Ya no está disponible».
 */
export type ResultadoTercero =
  | { ok: true }
  | { ok: false; motivo: 'red' | 'rechazo' | 'no_disponible' | 'sesion'; mensaje: string }

/** Columnas editables que llegan al servidor; `consentimiento_*` solo para concederlo, nunca para quitarlo. */
export type CambiosTercero = Record<string, unknown>

export interface TercerosApi {
  editarTercero(id: string, cambios: CambiosTercero): Promise<ResultadoTercero>
  borrarTercero(id: string): Promise<ResultadoTercero>
}

type ErrorServidor = { code?: string; message: string; status?: number }

const MENSAJE_RED = 'Sin conexión: no se guardó. Inténtalo de nuevo.'
const MENSAJES: Record<string, string> = {
  '23505': 'Ese número de documento ya lo tiene otro tercero.',
  '23514': 'Algún dato no es válido. Revisa los valores.',
  '42501': 'No tienes permiso para hacer este cambio.',
}

function aResultado(error: ErrorServidor | null): ResultadoTercero {
  if (!error) return { ok: true }
  // supabase-js devuelve los fallos de fetch como error sin código SQLSTATE ni PostgREST: es la red.
  if (!error.code) return { ok: false, motivo: 'red', mensaje: MENSAJE_RED }
  if (error.code === 'PGRST116') {
    return { ok: false, motivo: 'no_disponible', mensaje: 'Ya no está disponible: otro socio lo borró o cambió. Actualizamos la lista.' }
  }
  if (error.code === 'PGRST301' || error.status === 401 || /jwt/i.test(error.message)) {
    return { ok: false, motivo: 'sesion', mensaje: 'Tu sesión venció. Vuelve a entrar; lo que escribiste se conserva.' }
  }
  return { ok: false, motivo: 'rechazo', mensaje: MENSAJES[error.code] ?? 'El servidor rechazó el cambio.' }
}

async function intentar(f: () => PromiseLike<{ error: ErrorServidor | null }>): Promise<ResultadoTercero> {
  try {
    const { error } = await f()
    return aResultado(error)
  } catch {
    return { ok: false, motivo: 'red', mensaje: MENSAJE_RED }
  }
}

/** Únicas columnas que una edición puede tocar. El consentimiento se trata aparte: solo se concede, nunca se baja. */
const EDITABLES = [
  'nombre', 'telefono', 'tipo_documento', 'numero_documento', 'municipio', 'vereda', 'direccion',
  'latitud', 'longitud', 'productos_ofrecidos', 'notas', 'es_cliente', 'es_proveedor',
] as const

function columnasSeguras(cambios: CambiosTercero): CambiosTercero {
  const limpio: CambiosTercero = {}
  for (const k of EDITABLES) if (k in cambios) limpio[k] = cambios[k]
  if (cambios['consentimiento_datos'] === true && typeof cambios['consentimiento_en'] === 'string') {
    limpio['consentimiento_datos'] = true
    limpio['consentimiento_en'] = cambios['consentimiento_en']
  }
  return limpio
}

export function crearTercerosApi(cliente: SupabaseClient): TercerosApi {
  const vivo = (id: string, cambios: Record<string, unknown>) =>
    cliente.from('terceros').update(cambios).eq('id', id).is('deleted_at', null).select('id').single()
  return {
    editarTercero: (id, cambios) => intentar(() => vivo(id, columnasSeguras(cambios))),
    borrarTercero: (id) => intentar(() => vivo(id, { deleted_at: new Date().toISOString() })),
  }
}
