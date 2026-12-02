import { describe, expect, it } from 'vitest'
import type { Tercero } from '../../infra/db/db'
import { cambiosTercero, filtrarTerceros, formDeTercero, parcheLocal, validarForm } from './terceros'

const AHORA = new Date('2026-12-01T15:00:00Z')
const proveedor: Tercero = {
  id: 't1', nombre: 'Doña María Pérez', telefono: '3001234567', tipo_documento: 'CC', numero_documento: '1020304050',
  municipio: 'Zarzal', roles: ['proveedor'], es_cliente: false, es_proveedor: true, productos_ofrecidos: 'panela',
}
const cliente: Tercero = {
  id: 't2', nombre: 'Tienda La Esquina', telefono: '3109998877', roles: ['cliente'], es_cliente: true, es_proveedor: false,
  consentimiento_datos: true, consentimiento_en: '2026-11-01T10:00:00Z', lista_precio_id: 'l-may',
}

describe('[RF-TER-06] formulario de edición: de la fila al formulario', () => {
  it('rellena el formulario con lo que ya tiene el tercero', () => {
    expect(formDeTercero(proveedor)).toMatchObject({ rol: 'proveedor', nombre: 'Doña María Pérez', telefono: '3001234567', tipo_documento: 'CC', numero_documento: '1020304050', municipio: 'Zarzal', productos_ofrecidos: 'panela', consentimiento: false })
    expect(formDeTercero(cliente)).toMatchObject({ rol: 'cliente', consentimiento: true })
    expect(formDeTercero({ ...cliente, roles: ['cliente', 'proveedor'] }).rol).toBe('ambos')
  })
})

describe('[RF-TER-06][RN-DAT-01][E19] cambios: solo lo que el usuario cambió', () => {
  it('sin cambios no hay nada que enviar', () => {
    expect(cambiosTercero(proveedor, formDeTercero(proveedor), AHORA)).toEqual({})
  })

  it('un cambio manda solo esa columna', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), telefono: '311 222 3344' }, AHORA)).toEqual({ telefono: '3112223344' })
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), nombre: '  Doña Mary ' }, AHORA)).toEqual({ nombre: 'Doña Mary' })
  })

  it('vaciar un campo opcional lo deja en null', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), municipio: '' }, AHORA)).toEqual({ municipio: null })
  })

  it('cambiar el número de documento manda también el tipo (la unicidad es por tipo y número)', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), numero_documento: '999' }, AHORA)).toEqual({ numero_documento: '999', tipo_documento: 'CC' })
  })

  it('[E19] datos desactualizados: un proveedor viejo en caché que ya es cliente en el servidor no pierde el consentimiento ni el rol', () => {
    // El celular aún cree que es solo proveedor; el usuario solo cambia el teléfono.
    const c = cambiosTercero(proveedor, { ...formDeTercero(proveedor), telefono: '3112223344' }, AHORA)
    expect(c).toEqual({ telefono: '3112223344' })
    expect(c).not.toHaveProperty('es_cliente')
    expect(c).not.toHaveProperty('consentimiento_datos')
    expect(c).not.toHaveProperty('consentimiento_en')
  })

  it('[E19] un cliente con consentimiento nunca manda consentimiento al editar otra cosa, ni lista de precios', () => {
    const c = cambiosTercero(cliente, { ...formDeTercero(cliente), consentimiento: false, telefono: '3112223344' }, AHORA)
    expect(c).toEqual({ telefono: '3112223344' })
  })

  it('[RF-TER-05] agregar el rol cliente manda el consentimiento nuevo con su fecha', () => {
    const c = cambiosTercero(proveedor, { ...formDeTercero(proveedor), rol: 'ambos', consentimiento: true }, AHORA)
    expect(c).toEqual({ es_cliente: true, consentimiento_datos: true, consentimiento_en: AHORA.toISOString() })
  })

  it('quitar el rol cliente cambia solo el rol y no borra el consentimiento ya dado', () => {
    const c = cambiosTercero({ ...cliente, roles: ['cliente', 'proveedor'], es_proveedor: true }, { ...formDeTercero(cliente), rol: 'proveedor' }, AHORA)
    expect(c).toEqual({ es_cliente: false })
    expect(c).not.toHaveProperty('consentimiento_datos')
  })

  it('[RF-TER-06] un tercero nunca queda sin rol y para ser cliente exige consentimiento', () => {
    expect(validarForm({ ...formDeTercero(proveedor), rol: '' }).rol).toBeTruthy()
    expect(validarForm({ ...formDeTercero(proveedor), rol: 'ambos', consentimiento: false }).consentimiento).toBeTruthy()
  })
})

describe('[RF-TER-06] más cambios: ubicación, documento y productos', () => {
  const conUbicacion: Tercero = { ...proveedor, latitud: 5.1, longitud: -74.2 }
  it('cambiar o vaciar la ubicación manda números o null', () => {
    expect(cambiosTercero(conUbicacion, { ...formDeTercero(conUbicacion), latitud: '5,3', longitud: '-74.4' }, AHORA)).toEqual({ latitud: 5.3, longitud: -74.4 })
    expect(cambiosTercero(conUbicacion, { ...formDeTercero(conUbicacion), latitud: '', longitud: '' }, AHORA)).toEqual({ latitud: null, longitud: null })
  })
  it('cambiar solo el tipo de documento manda el número con el tipo nuevo', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), tipo_documento: 'NIT' }, AHORA)).toEqual({ numero_documento: '1020304050', tipo_documento: 'NIT' })
  })
  it('vaciar el documento manda número y tipo en null', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), numero_documento: '' }, AHORA)).toEqual({ numero_documento: null, tipo_documento: null })
  })
  it('productos que ofrece: se cambia siendo proveedor y no viaja si el rol queda solo cliente (el dato no se borra)', () => {
    expect(cambiosTercero(proveedor, { ...formDeTercero(proveedor), productos_ofrecidos: 'panela y café' }, AHORA)).toEqual({ productos_ofrecidos: 'panela y café' })
    const ambos: Tercero = { ...proveedor, roles: ['cliente', 'proveedor'], es_cliente: true, consentimiento_datos: true }
    expect(cambiosTercero(ambos, { ...formDeTercero(ambos), rol: 'cliente', productos_ofrecidos: 'otra cosa' }, AHORA)).toEqual({ es_proveedor: false })
  })
})

describe('[hallazgo 1] parche local: lo que el servidor aceptó se refleja en el teléfono', () => {
  it('copia las columnas cambiadas y recalcula los roles solo si cambiaron', () => {
    expect(parcheLocal(proveedor, { telefono: '311' })).toEqual({ telefono: '311' })
    expect(parcheLocal(proveedor, { es_cliente: true, consentimiento_datos: true, consentimiento_en: 'x' })).toEqual({
      es_cliente: true, consentimiento_datos: true, consentimiento_en: 'x', roles: ['cliente', 'proveedor'],
    })
    expect(parcheLocal({ ...proveedor, roles: ['cliente', 'proveedor'], es_cliente: true }, { es_proveedor: false })).toEqual({ es_proveedor: false, roles: ['cliente'] })
  })
})

describe('[RF-TER-06][RF-TER-02] los terceros borrados no salen en listas ni búsquedas', () => {
  const todos: Tercero[] = [proveedor, cliente, { id: 't4', nombre: 'Maria Borrada', roles: ['cliente'], deleted_at: '2026-11-30T10:00:00Z' }]
  it('filtrarTerceros los oculta con y sin texto de búsqueda', () => {
    expect(filtrarTerceros(todos, '', 'todos').map((t) => t.id)).toEqual(['t1', 't2'])
    expect(filtrarTerceros(todos, 'maria', 'todos').map((t) => t.id)).toEqual(['t1'])
  })
})
