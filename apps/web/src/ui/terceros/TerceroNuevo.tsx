import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  FORM_VACIO,
  armarDatos,
  esCliente,
  filaLocal,
  validarForm,
  type ErroresForm,
  type FormTercero,
} from '../../application/terceros/terceros'
import { uuidV7 } from '../../lib/uuid'
import type { Resolucion } from '../../infra/sync/pendientesService'
import { ErrorDominio, RequiereConexionError, type ResultadoCommit } from '../../infra/sync/writer'
import { Aviso } from '../componentes/Aviso'
import { Boton, BotonEnlace, CLASES_ENLACE } from '../componentes/Boton'
import { Pagina } from '../componentes/Pagina'
import { usePendientesCtx } from '../pendientes/contexto'
import { CamposTercero } from './CamposTercero'

interface Candidato {
  id: string
  nombre?: string
  telefono?: string
  municipio?: string
}

type DatosNuevo = ReturnType<typeof armarDatos>

type Resultado =
  | { tipo: 'aplicado'; usado?: string; nota?: string }
  | { tipo: 'encolado'; aviso?: string; fotoFallo?: boolean }
  /** La decisión quedó guardada, pero no se pudo subir: sigue pendiente. */
  | { tipo: 'sigue'; sesion?: boolean; fotoFallo?: boolean }
  | {
      tipo: 'revision'
      /** Op en la cola (proveedor) que espera la decisión; sin ella (cliente, solo con conexión) no se guardó nada. */
      opId?: string
      candidatos: Candidato[]
      datos: DatosNuevo
      id: string
      /** El alta se envió y no llegó la respuesta: puede que el servidor ya lo haya creado. */
      incierto?: boolean
    }

const candidatosDe = (c: unknown[]): Candidato[] => c.filter((x): x is Candidato => !!x && typeof (x as Candidato).id === 'string')
const textoCandidato = (c: Candidato) => c.nombre || 'sin nombre'

/** Alta de cliente, proveedor o ambos (RF-TER-01/03/05). Proveedor: offline; cliente: solo con conexión (D-009). */
export function TerceroNuevo() {
  const { escritor, adjuntos, servicio } = usePendientesCtx()
  const [form, setForm] = useState<FormTercero>(FORM_VACIO)
  const [errores, setErrores] = useState<ErroresForm>({})
  const [archivo, setArchivo] = useState<File | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setAviso(null)
    const errs = validarForm(form)
    setErrores(errs)
    if (Object.keys(errs).length > 0 || !escritor) {
      if (!escritor) setAviso('La aplicación aún no está lista. Intenta de nuevo.')
      return
    }
    const id = uuidV7()
    const datos = armarDatos(form, id, new Date())
    setEnviando(true)
    try {
      const r: ResultadoCommit = await escritor.commit({
        tipo: 'tercero.crear',
        datos,
        filasLocales: [{ tabla: 'terceros', fila: filaLocal(datos) }],
        soloEnLinea: esCliente(form.rol), // D-009
      })
      // En revisión la foto espera a la decisión: «Usar a …» borra este id provisional y la foto quedaría huérfana.
      let fotoFallo = false
      if (archivo && adjuntos && r.estado !== 'revision') {
        try {
          await adjuntos.guardar({ opId: r.op_id, entidad: 'tercero', entidadId: id, archivo })
          if (r.estado === 'aplicada') await adjuntos.subirListas().catch(() => undefined)
        } catch {
          fotoFallo = true
        }
      }
      if (r.estado === 'aplicada') setResultado({ tipo: 'aplicado' })
      else if (r.estado === 'encolada') setResultado({ tipo: 'encolado', aviso: r.aviso, fotoFallo })
      else setResultado({ tipo: 'revision', opId: r.encolada ? r.op_id : undefined, candidatos: candidatosDe(r.candidatos), datos, id })
    } catch (err) {
      if (err instanceof RequiereConexionError) setAviso('Requiere conexión. Los clientes solo se crean con internet; no se guardó nada.')
      else if (err instanceof ErrorDominio) setAviso(err.message)
      else setAviso('No se pudo guardar. Intenta de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  /** Guarda la foto elegida con el tercero ya creado y la sube; devuelve false si no se pudo guardar. */
  async function guardarFoto(opId: string, terceroId: string): Promise<boolean> {
    if (!archivo || !adjuntos) return true
    try {
      await adjuntos.guardar({ opId, entidad: 'tercero', entidadId: terceroId, archivo })
      await adjuntos.subirListas().catch(() => undefined)
      return true
    } catch {
      return false
    }
  }

  /**
   * Decide un posible duplicado sin salir de la pantalla (RF-TER-04). Con la op en la cola (proveedor): escribe la
   * resolución en ella y la sube. Sin op (cliente, solo con conexión): vuelve a enviar el alta con la resolución.
   */
  async function decidir(r: Extract<Resultado, { tipo: 'revision' }>, resolucion: Resolucion, usado?: string) {
    setAviso(null)
    setEnviando(true)
    try {
      if (r.opId) {
        await servicio.resolver(r.opId, resolucion)
        const s = (await servicio.subir([r.opId])).resultados[0]
        if (s?.status === 'ok' || s?.status === 'ya_aplicada') {
          if (!archivo) setResultado({ tipo: 'aplicado', usado })
          else if (resolucion.tipo === 'usar_existente') setResultado({ tipo: 'aplicado', usado, nota: 'La foto no se guardó: no se creó un tercero nuevo.' })
          else setResultado({ tipo: 'aplicado', usado, nota: (await guardarFoto(r.opId, r.id)) ? undefined : 'La foto no se pudo guardar.' })
        } else if (s?.status === 'error') setAviso(s.error?.mensaje ?? 'El servidor rechazó la operación.')
        else if (s?.status === 'revision') setAviso('Todavía hay un parecido. Elige otra opción.')
        else {
          // La decisión de crear queda en la cola y el tercero sí se creará: la foto se guarda con su op.
          const fotoOk = resolucion.tipo !== 'crear_igual' || !archivo || (await guardarFoto(r.opId, r.id))
          setResultado({ tipo: 'sigue', sesion: s?.status === 'no_aplicado', fotoFallo: !fotoOk })
        }
        return
      }
      if (!escritor) {
        setAviso('La aplicación aún no está lista. Intenta de nuevo.')
        return
      }
      if (!navigator.onLine) {
        // Sin señal el alta ni sale: se dice tal cual, sin sugerir que el servidor pudo haberlo creado.
        setAviso('Requiere conexión. Los clientes solo se crean con internet; no se guardó nada.')
        return
      }
      const c = await escritor.commit({
        tipo: 'tercero.crear',
        datos: { ...r.datos, resolucion },
        filasLocales: [{ tabla: 'terceros', fila: filaLocal(r.datos) }],
        soloEnLinea: true, // sin op en la cola solo hay clientes (D-009)
      })
      if (c.estado !== 'aplicada') {
        setAviso(c.estado === 'revision' ? 'Todavía hay un parecido. Elige otra opción.' : 'No se pudo guardar. Intenta de nuevo.')
        return
      }
      const fotoOk = !archivo || (await guardarFoto(c.op_id, r.id))
      setResultado({ tipo: 'aplicado', usado, nota: fotoOk ? undefined : 'La foto no se pudo guardar.' })
    } catch (err) {
      // El servidor pudo aplicar el alta y perderse la respuesta: no se afirma que no se guardó nada.
      if (err instanceof RequiereConexionError) {
        setAviso('Requiere conexión. No se pudo confirmar si el tercero se creó: revisa la lista de terceros antes de reintentar.')
        setResultado({ ...r, incierto: true })
      }
      else if (err instanceof ErrorDominio) setAviso(err.message)
      else setAviso('No se pudo guardar. Intenta de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  if (resultado) {
    return (
      <Pagina titulo="Nuevo tercero" volverA="/terceros">
        {resultado.tipo === 'aplicado' && (
          <Aviso>{resultado.usado ? `Listo: se usó a ${resultado.usado}. No se creó otro tercero.` : 'Tercero guardado.'}</Aviso>
        )}
        {resultado.tipo === 'aplicado' && resultado.nota && <Aviso tono="advertencia">{resultado.nota}</Aviso>}
        {resultado.tipo === 'sigue' && (
          <Aviso tono="advertencia">
            {resultado.sesion
              ? 'Tu decisión quedó guardada en este teléfono, pero el servidor no la aceptó (sesión vencida o falla temporal): vuelve a entrar si hace falta. Sigue pendiente. Se sube cuando pulses «Subir seleccionados» en'
              : 'Tu decisión quedó guardada en este teléfono, pero sin conexión: sigue pendiente. Se sube cuando pulses «Subir seleccionados» en'}{' '}
            <Link to="/pendientes" className={CLASES_ENLACE}>
              Pendientes
            </Link>
            .{resultado.fotoFallo ? ' La foto no se pudo guardar.' : ''}
          </Aviso>
        )}
        {resultado.tipo === 'encolado' && (
          <Aviso tono="advertencia">
            Guardado en este teléfono. Se sube cuando pulses «Subir seleccionados» en{' '}
            <Link to="/pendientes" className={CLASES_ENLACE}>
              Pendientes
            </Link>
            .{resultado.aviso ? ` ${resultado.aviso}` : ''}
            {resultado.fotoFallo ? ' La foto no se pudo guardar.' : ''}
          </Aviso>
        )}
        {resultado.tipo === 'revision' && (
          <Aviso tono="advertencia">
            <p className="font-medium">Posible duplicado: ya existe algo parecido.</p>
            <p>
              {resultado.opId
                ? 'Elige qué hacer antes de que se guarde.'
                : resultado.incierto
                  ? 'Puede que ya se haya creado. Revisa la lista antes de crearlo otra vez.'
                  : 'No se guardó nada. Revisa si es la misma persona.'}
            </p>
            {resultado.opId && archivo && <p>La foto se guarda solo si creas el tercero aquí.</p>}
            <ul className="my-2 flex flex-col gap-3">
              {resultado.candidatos.map((c) => (
                <li key={c.id} className="flex flex-col gap-2">
                  <span>
                    {textoCandidato(c)}
                    {c.telefono ? ` · ${c.telefono}` : ''}
                    {c.municipio ? ` · ${c.municipio}` : ''}
                  </span>
                  {resultado.opId ? (
                    <Boton disabled={enviando} onClick={() => void decidir(resultado, { tipo: 'usar_existente', tercero_id: c.id }, textoCandidato(c))}>
                      {`Usar a ${textoCandidato(c)}`}
                    </Boton>
                  ) : (
                    <BotonEnlace to={`/terceros/${c.id}`}>{`Abrir a ${textoCandidato(c)}`}</BotonEnlace>
                  )}
                </li>
              ))}
            </ul>
            <Boton variante="secundario" disabled={enviando} onClick={() => void decidir(resultado, { tipo: 'crear_igual' })}>
              Crear de todos modos
            </Boton>
            {resultado.opId && (
              <p className="mt-2">
                <Link to="/pendientes" className={CLASES_ENLACE}>
                  Decidir después en Pendientes
                </Link>
              </p>
            )}
          </Aviso>
        )}
        {aviso && <Aviso tono="error">{aviso}</Aviso>}
        <BotonEnlace to="/terceros">Ir a la lista</BotonEnlace>
        <Boton
          variante="secundario"
          onClick={() => {
            setForm(FORM_VACIO)
            setArchivo(null)
            setResultado(null)
            setAviso(null)
          }}
        >
          Crear otro
        </Boton>
      </Pagina>
    )
  }

  return (
    <Pagina titulo="Nuevo tercero" volverA="/terceros">
      <form onSubmit={guardar} noValidate className="flex flex-col gap-5">
        <CamposTercero form={form} setForm={setForm} errores={errores} alElegirFoto={setArchivo} nota="Los clientes solo se crean con conexión." />

        {aviso && <Aviso tono="error">{aviso}</Aviso>}
        <Boton type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar'}
        </Boton>
      </form>
    </Pagina>
  )
}
