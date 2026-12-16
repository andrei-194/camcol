import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { crearTercerosApi } from './tercerosApi'

type Resp = { error: { code?: string; message: string } | null; data?: unknown }

/** Cliente de Supabase falso: anota cada eslabón de la cadena `from().update().eq().is().select().single()`. */
function clienteFalso(respuesta: Resp | (() => Promise<Resp>)) {
  const llamadas: unknown[][] = []
  const cadena: Record<string, unknown> = {}
  for (const m of ['update', 'eq', 'is', 'select']) {
    cadena[m] = (...a: unknown[]) => {
      llamadas.push([m, ...a])
      return cadena
    }
  }
  cadena['single'] = () => (typeof respuesta === 'function' ? respuesta() : Promise.resolve(respuesta))
  const cliente = {
    from: (t: string) => {
      llamadas.push(['from', t])
      return cadena
    },
  } as unknown as SupabaseClient
  return { cliente, llamadas }
}

describe('[RF-TER-06] escrituras de terceros (solo con conexión, UPDATE directo)', () => {
  it('editar: actualiza solo las columnas recibidas, de un tercero que no esté borrado', async () => {
    const { cliente, llamadas } = clienteFalso({ error: null, data: { id: 't1' } })
    const r = await crearTercerosApi(cliente).editarTercero('t1', { telefono: '3112223344' })
    expect(r).toEqual({ ok: true })
    expect(llamadas).toContainEqual(['from', 'terceros'])
    expect(llamadas).toContainEqual(['update', { telefono: '3112223344' }]) // sin consentimiento ni lista de precios
    expect(llamadas).toContainEqual(['eq', 'id', 't1'])
    expect(llamadas).toContainEqual(['is', 'deleted_at', null]) // no edita sobre uno que el otro socio ya borró
  })

  it('editar: nunca manda consentimiento ni lista de precios, aunque el llamador los pase', async () => {
    const { cliente, llamadas } = clienteFalso({ error: null, data: { id: 't1' } })
    await crearTercerosApi(cliente).editarTercero('t1', {
      nombre: 'Nuevo',
      consentimiento_datos: false,
      consentimiento_en: null,
      lista_precio_id: null,
    } as never)
    expect(llamadas).toContainEqual(['update', { nombre: 'Nuevo' }])
  })

  it('editar: solo viajan columnas editables (lista blanca); nada de deleted_at, created_by ni id', async () => {
    const { cliente, llamadas } = clienteFalso({ error: null, data: { id: 't1' } })
    await crearTercerosApi(cliente).editarTercero('t1', { nombre: 'Nuevo', deleted_at: null, created_by: 'x', id: 'otro', es_cliente: true } as never)
    expect(llamadas).toContainEqual(['update', { nombre: 'Nuevo', es_cliente: true }])
  })

  it('editar: el consentimiento solo viaja al concederlo, con su fecha', async () => {
    const { cliente, llamadas } = clienteFalso({ error: null, data: { id: 't1' } })
    await crearTercerosApi(cliente).editarTercero('t1', { es_cliente: true, consentimiento_datos: true, consentimiento_en: '2026-12-01T15:00:00.000Z' })
    expect(llamadas).toContainEqual(['update', { es_cliente: true, consentimiento_datos: true, consentimiento_en: '2026-12-01T15:00:00.000Z' }])
  })

  it('borrar: marca deleted_at con la hora y no toca otra columna', async () => {
    const { cliente, llamadas } = clienteFalso({ error: null, data: { id: 't1' } })
    const r = await crearTercerosApi(cliente).borrarTercero('t1')
    expect(r).toEqual({ ok: true })
    const upd = llamadas.find((l) => l[0] === 'update')![1] as Record<string, unknown>
    expect(Object.keys(upd)).toEqual(['deleted_at'])
    expect(Number.isNaN(Date.parse(String(upd['deleted_at'])))).toBe(false)
    expect(llamadas).toContainEqual(['is', 'deleted_at', null])
  })

  it('número de documento repetido (23505): lo dice nombrando la causa', async () => {
    const { cliente } = clienteFalso({ error: { code: '23505', message: 'duplicate key terceros_documento_uq' } })
    const r = await crearTercerosApi(cliente).editarTercero('t1', { numero_documento: '123' })
    expect(r).toMatchObject({ ok: false, motivo: 'rechazo' })
    expect(r.ok === false && r.mensaje).toMatch(/número de documento.*otro tercero/i)
  })

  it('cero filas (PGRST116): «Ya no está disponible», para que la pantalla se actualice', async () => {
    const { cliente } = clienteFalso({ error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } })
    const r = await crearTercerosApi(cliente).borrarTercero('t1')
    expect(r).toMatchObject({ ok: false, motivo: 'no_disponible' })
    expect(r.ok === false && r.mensaje).toMatch(/ya no está disponible/i)
  })

  it('sesión vencida (JWT): pide volver a entrar y dice que lo escrito se conserva', async () => {
    const { cliente } = clienteFalso({ error: { code: 'PGRST301', message: 'JWT expired' } })
    const r = await crearTercerosApi(cliente).editarTercero('t1', { nombre: 'X' })
    expect(r).toMatchObject({ ok: false, motivo: 'sesion' })
    expect(r.ok === false && r.mensaje).toMatch(/vuelve a entrar/i)
  })

  it('sin red (error sin código o excepción): motivo red, nada se encola', async () => {
    const a = clienteFalso({ error: { message: 'TypeError: Failed to fetch' } })
    expect(await crearTercerosApi(a.cliente).editarTercero('t1', { nombre: 'X' })).toMatchObject({ ok: false, motivo: 'red' })
    const b = clienteFalso(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await crearTercerosApi(b.cliente).borrarTercero('t1')).toMatchObject({ ok: false, motivo: 'red' })
  })

  it('otro rechazo del servidor (p. ej. RLS 42501): motivo rechazo', async () => {
    const { cliente } = clienteFalso({ error: { code: '42501', message: 'permission denied' } })
    expect(await crearTercerosApi(cliente).editarTercero('t1', { nombre: 'X' })).toMatchObject({ ok: false, motivo: 'rechazo' })
  })
})
