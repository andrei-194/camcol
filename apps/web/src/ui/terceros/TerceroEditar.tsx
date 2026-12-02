import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTercerosApi } from '../../application/terceros/contexto'
import { cambiosTercero, formDeTercero, parcheLocal, validarForm, type ErroresForm, type FormTercero } from '../../application/terceros/terceros'
import type { Tercero } from '../../infra/db/db'
import { Aviso } from '../componentes/Aviso'
import { Boton, CLASES_ENLACE } from '../componentes/Boton'
import { Pagina } from '../componentes/Pagina'
import { usePendientesCtx } from '../pendientes/contexto'
import { CamposTercero } from './CamposTercero'

/** Sin señal no se guarda ni se encola nada (D-009): se mira al pulsar, no solo al abrir. */
export const sinConexion = () => typeof navigator !== 'undefined' && navigator.onLine === false
export const AVISO_SIN_CONEXION = 'Requiere conexión. Editar o borrar un tercero necesita internet; no se guardó nada.'

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; t: Tercero | undefined }

/** Edición de un tercero (RF-TER-06): solo con conexión; manda solo las columnas que cambió el usuario (E19). */
export function TerceroEditar() {
  const { id = '' } = useParams()
  const { db } = usePendientesCtx()
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' })
  useEffect(() => {
    let vigente = true
    db.terceros
      .get(id)
      .then((t) => vigente && setCarga({ fase: 'listo', t }))
      .catch(() => vigente && setCarga({ fase: 'error' }))
    return () => {
      vigente = false
    }
  }, [db, id])

  if (carga.fase === 'cargando') {
    return (
      <Pagina titulo="Editar tercero" volverA={`/terceros/${id}`}>
        <p role="status">Cargando…</p>
      </Pagina>
    )
  }
  if (carga.fase === 'error') {
    return (
      <Pagina titulo="Editar tercero" volverA="/terceros">
        <Aviso tono="error">No se pudo leer el tercero.</Aviso>
      </Pagina>
    )
  }
  const t = carga.t
  if (!t || t['deleted_at']) {
    return (
      <Pagina titulo="Editar tercero" volverA="/terceros">
        <Aviso>Este tercero ya no está disponible.</Aviso>
      </Pagina>
    )
  }
  if (t._pendiente) {
    return (
      <Pagina titulo="Editar tercero" volverA={`/terceros/${id}`}>
        <Aviso tono="advertencia">
          Para editarlo, súbelo primero desde{' '}
          <Link to="/pendientes" className={CLASES_ENLACE}>
            Pendientes
          </Link>
          .
        </Aviso>
      </Pagina>
    )
  }
  return <FormularioEdicion original={t} />
}

function FormularioEdicion({ original }: { original: Tercero }) {
  const { db } = usePendientesCtx()
  const navegar = useNavigate()
  const { api, refrescar } = useTercerosApi()
  const [form, setForm] = useState<FormTercero>(() => formDeTercero(original))
  const [errores, setErrores] = useState<ErroresForm>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const ocupado = useRef(false)
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (ocupado.current) return
    setAviso(null)
    const errs = validarForm(form)
    setErrores(errs)
    if (Object.keys(errs).length > 0) return
    const cambios = cambiosTercero(original, form, new Date())
    if (Object.keys(cambios).length === 0) {
      setAviso('No hay cambios que guardar.')
      return
    }
    if (sinConexion()) {
      setAviso(AVISO_SIN_CONEXION)
      return
    }
    ocupado.current = true
    setEnviando(true)
    try {
      const r = await api.editarTercero(original.id, cambios)
      if (r.ok) {
        // Lo que el servidor aceptó se ve ya en el teléfono; el pull solo reconcilia y no bloquea la pantalla.
        await db.terceros.update(original.id, parcheLocal(original, cambios))
        void refrescar().catch(() => undefined)
        if (montado.current) navegar(`/terceros/${original.id}`, { state: { aviso: 'Cambios guardados.' } })
        return
      }
      setAviso(r.mensaje)
      if (r.motivo === 'no_disponible') void refrescar().catch(() => undefined)
    } finally {
      ocupado.current = false
      setEnviando(false)
    }
  }

  return (
    <Pagina titulo="Editar tercero" volverA={`/terceros/${original.id}`}>
      <form onSubmit={guardar} noValidate className="flex flex-col gap-5">
        <CamposTercero form={form} setForm={setForm} errores={errores} />
        {aviso && <Aviso tono="error">{aviso}</Aviso>}
        <Boton type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar cambios'}
        </Boton>
      </form>
    </Pagina>
  )
}
