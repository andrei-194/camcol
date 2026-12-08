import { liveQuery } from 'dexie'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTercerosApi } from '../../application/terceros/contexto'
import type { Tercero } from '../../infra/db/db'
import { Aviso } from '../componentes/Aviso'
import { Boton, CLASES_ENLACE } from '../componentes/Boton'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { Pagina } from '../componentes/Pagina'
import { Tarjeta } from '../componentes/Tarjeta'
import { usePendientesCtx } from '../pendientes/contexto'
import { AVISO_SIN_CONEXION, sinConexion } from './TerceroEditar'

const CAMPOS: Array<[string, string]> = [
  ['telefono', 'Teléfono'],
  ['numero_documento', 'Documento'],
  ['municipio', 'Municipio'],
  ['vereda', 'Vereda'],
  ['direccion', 'Dirección'],
  ['productos_ofrecidos', 'Productos que ofrece'],
  ['notas', 'Notas'],
]

/**
 * Detalle de un tercero (RF-TER-01) con Editar y Borrar, solo con conexión (RF-TER-06). Un tercero borrado se ve,
 * marcado y sin acciones, porque los pedidos y compras históricos siguen apuntando a él.
 */
export function TerceroDetalle() {
  const { id = '' } = useParams()
  const { db } = usePendientesCtx()
  const { api, refrescar } = useTercerosApi()
  const navegar = useNavigate()
  const { state } = useLocation() as { state: { aviso?: string } | null }
  const [estado, setEstado] = useState<{ fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; t: Tercero | undefined }>({ fase: 'cargando' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [borrando, setBorrando] = useState(false)
  const ocupado = useRef(false)

  useEffect(() => {
    // En vivo: si el pull marca borrado al tercero que se está viendo, la pantalla lo refleja sola.
    const sub = liveQuery(() => db.terceros.get(id)).subscribe({
      next: (t) => setEstado({ fase: 'listo', t }),
      error: () => setEstado({ fase: 'error' }),
    })
    return () => sub.unsubscribe()
  }, [db, id])
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  if (estado.fase !== 'listo' || !estado.t) {
    return (
      <Pagina titulo="Tercero" volverA="/terceros">
        {estado.fase === 'cargando' && <p role="status">Cargando…</p>}
        {estado.fase === 'error' && <Aviso tono="error">No se pudo leer el tercero.</Aviso>}
        {estado.fase === 'listo' && <Aviso>No se encontró este tercero en el teléfono.</Aviso>}
      </Pagina>
    )
  }
  const t = estado.t
  const borrado = !!t['deleted_at']
  const lat = t['latitud']
  const lng = t['longitud']

  function pedirEdicion() {
    if (sinConexion()) return setAviso(AVISO_SIN_CONEXION)
    setAviso(null)
    navegar(`/terceros/${id}/editar`)
  }
  function pedirBorrado() {
    if (sinConexion()) return setAviso(AVISO_SIN_CONEXION)
    setAviso(null)
    setConfirmando(true)
  }
  async function borrar() {
    if (ocupado.current) return
    if (sinConexion()) {
      setConfirmando(false)
      return setAviso(AVISO_SIN_CONEXION)
    }
    ocupado.current = true
    setBorrando(true)
    try {
      const r = await api.borrarTercero(id)
      if (r.ok) {
        // El borrado se ve ya en el teléfono; el pull solo reconcilia y no bloquea la pantalla.
        await db.terceros.update(id, { deleted_at: new Date().toISOString() })
        void refrescar().catch(() => undefined)
        if (montado.current) navegar('/terceros', { state: { aviso: 'Tercero borrado.' } })
        return
      }
      setConfirmando(false)
      setAviso(r.mensaje)
      if (r.motivo === 'no_disponible') void refrescar().catch(() => undefined)
    } finally {
      ocupado.current = false
      setBorrando(false)
    }
  }

  return (
    <Pagina titulo={String(t['nombre'] ?? '')} volverA="/terceros">
      {state?.aviso && <Aviso>{state.aviso}</Aviso>}
      <div className="flex flex-wrap gap-2">
        {(t.roles ?? []).map((r) => (
          <EtiquetaEstado key={r} tono="acento">
            {r === 'cliente' ? 'Cliente' : 'Proveedor'}
          </EtiquetaEstado>
        ))}
        {t._pendiente && <EtiquetaEstado tono="advertencia">⏳ Sin subir</EtiquetaEstado>}
        {borrado && <EtiquetaEstado tono="advertencia">Borrado</EtiquetaEstado>}
      </div>
      <Tarjeta>
        <dl className="flex flex-col gap-3">
          {CAMPOS.filter(([k]) => t[k]).map(([k, etiqueta]) => (
            <div key={k}>
              <dt className="text-pequeno text-texto-secundario">{etiqueta}</dt>
              <dd className="break-words text-texto">{String(t[k])}</dd>
            </div>
          ))}
          {lat != null && lng != null && (
            <div>
              <dt className="text-pequeno text-texto-secundario">Ubicación</dt>
              <dd className="text-texto">
                {String(lat)}, {String(lng)}
              </dd>
            </div>
          )}
        </dl>
      </Tarjeta>
      {aviso && <Aviso tono="error">{aviso}</Aviso>}
      {!borrado && t._pendiente && (
        <Aviso tono="advertencia">
          Para editarlo o borrarlo, súbelo primero desde{' '}
          <Link to="/pendientes" className={CLASES_ENLACE}>
            Pendientes
          </Link>
          .
        </Aviso>
      )}
      {!borrado && !t._pendiente && !confirmando && (
        <div className="flex flex-col gap-3">
          <Boton onClick={pedirEdicion}>Editar</Boton>
          <Boton variante="secundario" onClick={pedirBorrado}>
            Borrar
          </Boton>
        </div>
      )}
      {confirmando && (
        <div role="alertdialog" aria-labelledby="confirma-borrar" className="flex flex-col gap-3 rounded-tarjeta border-2 border-peligro bg-peligro-suave p-4">
          <p id="confirma-borrar" className="font-medium text-texto">
            {`¿Borrar a ${String(t['nombre'] ?? '')}?`}
          </p>
          <p className="text-texto">
            No se puede deshacer desde la app. Dejará de salir en listas y búsquedas; sus pedidos y compras seguirán mostrando su nombre.
          </p>
          <Boton variante="peligro" disabled={borrando} onClick={() => void borrar()}>
            {borrando ? 'Borrando…' : 'Sí, borrar'}
          </Boton>
          <Boton variante="secundario" disabled={borrando} onClick={() => setConfirmando(false)}>
            Cancelar
          </Boton>
        </div>
      )}
    </Pagina>
  )
}
