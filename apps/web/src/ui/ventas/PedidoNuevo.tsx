import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useCatalogo, useCatalogoCtx } from '../../application/catalogo/contexto'
import type { PrecioLista } from '../../domain/pricing/pricing'
import {
  agregarArticulo,
  armarDatosPedido,
  conResolucion,
  filaLocalPedido,
  formVacio,
  precioLinea,
  precioPactado,
  terceroNuevoLocal,
  textoAdvertencias,
  totalesPedido,
  validarPedido,
  type ContextoPedido,
  type DatosPedido,
  type Entrega,
  type ErroresPedido,
  type FormPedido,
  type Origen,
  type Resolucion,
  type ResultadoPedido,
} from '../../application/ventas/pedido'
import { filtrarTerceros } from '../../application/terceros/terceros'
import type { Tercero } from '../../infra/db/db'
import { ErrorDominio, RequiereConexionError, type ResultadoCommit } from '../../infra/sync/writer'
import { hoyBogota } from '../../lib/formato'
import { uuidV7 } from '../../lib/uuid'
import { Aviso } from '../componentes/Aviso'
import { Boton, BotonEnlace } from '../componentes/Boton'
import { CampoTexto } from '../componentes/CampoTexto'
import { Dinero } from '../componentes/Dinero'
import { Pagina } from '../componentes/Pagina'
import { Tarjeta } from '../componentes/Tarjeta'
import { CampoSelect, texto } from '../catalogo/campos'
import { usePendientesCtx } from '../pendientes/contexto'

const ORIGENES: Array<{ valor: Origen; texto: string }> = [
  { valor: 'whatsapp', texto: 'WhatsApp' },
  { valor: 'web', texto: 'Web' },
  { valor: 'manual', texto: 'Manual' },
]
const ENTREGAS: Array<{ valor: Entrega; texto: string }> = [
  { valor: 'transportadora', texto: 'Transportadora' },
  { valor: 'propia', texto: 'Entrega propia' },
  { valor: 'recoge', texto: 'Recoge el cliente' },
]
const AVISO_SIN_CONEXION = 'Requiere conexión. Los pedidos solo se crean con internet; no se guardó nada.'
// Con señal mala el servidor pudo aplicar el pedido y no llegar la respuesta: no se afirma que no se guardó nada.
const AVISO_INCIERTO = 'Requiere conexión. Puede que el pedido ya se haya creado: revisa en Ventas antes de reintentar.'
const MAX_RESULTADOS = 6

interface Candidato {
  id: string
  nombre?: string
  telefono?: string
  municipio?: string
}
type Resultado =
  | { tipo: 'creado'; advertencias: string[] }
  | { tipo: 'revision'; candidatos: Candidato[]; datos: DatosPedido }

const candidatosDe = (c: unknown[]): Candidato[] => c.filter((x): x is Candidato => !!x && typeof (x as Candidato).id === 'string')

/**
 * Nuevo pedido de venta (RF-VEN-01/02/03/08, D-022). Solo con conexión (D-009): nunca se encola. Cliente existente
 * (búsqueda local) o nuevo; el catálogo se agrega con un toque por artículo (RNF-UX-05); el precio de lista es una
 * vista previa y lo decide el servidor.
 */
export function PedidoNuevo() {
  const { db, escritor } = usePendientesCtx()
  const { refrescar } = useCatalogoCtx()
  const catalogo = useCatalogo()
  const [form, setForm] = useState<FormPedido>(() => formVacio())
  const [busqueda, setBusqueda] = useState('')
  const [errores, setErrores] = useState<ErroresPedido>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [intentos, setIntentos] = useState(0)
  const ocupado = useRef(false)
  // Un reenvío del mismo pedido (misma firma) reutiliza op_id, ids y hora: si el servidor ya lo aplicó, no se duplica.
  const intento = useRef<{ firma: string; opId: string; ids: string[]; ahora: Date } | null>(null)
  const decisiones = useRef<Record<string, string>>({})
  const formulario = useRef<HTMLFormElement>(null)

  const datos = catalogo.fase === 'listo' ? catalogo.datos : null
  const articulos = useMemo(() => (datos ? datos.articulos.filter((a) => a.activo !== false) : []), [datos])
  const clientes = useMemo(() => (datos ? (datos.clientes as Tercero[]) : []), [datos])
  const cliente = form.clienteId ? clientes.find((c) => c.id === form.clienteId) : undefined

  const ctx: ContextoPedido = useMemo(
    () => ({
      catalogo: {
        listaPublicaId: String(datos?.listas.find((l) => l.es_publica)?.id ?? ''),
        precios: (datos?.precios ?? []).map((p): PrecioLista => ({
          listaId: String(p['lista_id']),
          articuloId: String(p['articulo_id']),
          precio: Number(p['precio']),
          cantidadMinima: Number(p['cantidad_minima'] ?? 1),
        })),
      },
      listaClienteId: cliente ? ((cliente['lista_precio_id'] as string | null | undefined) ?? null) : null,
      tasas: Object.fromEntries(articulos.map((a) => [a.id, Number(a['tasa_impuesto'] ?? 0)])),
    }),
    [datos, articulos, cliente],
  )
  const nombres = useMemo(() => Object.fromEntries(articulos.map((a) => [a.id, texto(a, 'nombre')])), [articulos])
  const totales = useMemo(() => totalesPedido(form, ctx), [form, ctx])
  const resultadosBusqueda = useMemo(
    () => (busqueda.trim() ? filtrarTerceros(clientes, busqueda, 'todos').slice(0, MAX_RESULTADOS) : []),
    [clientes, busqueda],
  )

  useEffect(() => {
    if (intentos === 0) return
    const destino = formulario.current?.querySelector('[aria-invalid="true"]') ?? formulario.current?.querySelector('[data-error]')
    ;(destino as HTMLElement | null)?.focus()
  }, [intentos])

  const poner = <K extends keyof FormPedido>(k: K, v: FormPedido[K]) => setForm((f) => ({ ...f, [k]: v }))
  const ponerLinea = (i: number, parcial: Partial<FormPedido['lineas'][number]>) =>
    setForm((f) => ({ ...f, lineas: f.lineas.map((l, j) => (j === i ? { ...l, ...parcial } : l)) }))
  const elegirCliente = (c: Tercero) => {
    setForm((f) => ({
      ...f,
      clienteId: c.id,
      clienteNuevo: null,
      direccionEntrega: f.direccionEntrega || texto(c, 'direccion'), // no pisa lo que ya se escribió
      municipioEntrega: f.municipioEntrega || texto(c, 'municipio'),
    }))
    setBusqueda('')
  }
  const sinConexion = () => typeof navigator !== 'undefined' && navigator.onLine === false

  /** Envía el pedido (con la decisión sobre un posible duplicado de cliente nuevo, si ya la hay). */
  async function enviar(armado: DatosPedido, opId: string, ahora: Date) {
    if (ocupado.current) return
    if (!escritor) {
      setAviso('La aplicación aún no está lista. Intenta de nuevo.')
      return
    }
    if (sinConexion()) {
      setAviso(AVISO_SIN_CONEXION)
      return
    }
    ocupado.current = true
    setEnviando(true)
    setAviso(null)
    try {
      const r: ResultadoCommit = await escritor.commit({ tipo: 'pedido_venta.crear', datos: armado, soloEnLinea: true, opId })
      if (r.estado === 'revision') {
        intento.current = null // nada se guardó: lo que siga es otro intento
        setResultado({ tipo: 'revision', candidatos: candidatosDe(r.candidatos), datos: armado })
        return
      }
      if (r.estado !== 'aplicada') {
        setAviso(AVISO_INCIERTO)
        return
      }
      const res = r.resultado as ResultadoPedido
      // Se ve al instante en el teléfono; el pull solo reconcilia y no bloquea la pantalla.
      if (res?.pedido_id) {
        await db.pedidos_venta.put(filaLocalPedido(armado, res, ahora)).catch(() => undefined)
        const nuevo = terceroNuevoLocal(armado, res)
        if (nuevo && !(await db.terceros.get(String(nuevo['id'])).catch(() => undefined))) await db.terceros.put(nuevo).catch(() => undefined)
      }
      void refrescar().catch(() => undefined)
      setResultado({ tipo: 'creado', advertencias: textoAdvertencias(res?.advertencias, nombres) })
    } catch (err) {
      if (err instanceof RequiereConexionError) setAviso(AVISO_INCIERTO)
      else if (err instanceof ErrorDominio) setAviso(err.message)
      else setAviso('No se pudo crear el pedido. Intenta de nuevo.')
    } finally {
      ocupado.current = false
      setEnviando(false)
    }
  }

  async function crear(e: FormEvent) {
    e.preventDefault()
    if (ocupado.current) return
    setAviso(null)
    const errs = validarPedido(form, ctx, hoyBogota())
    if (form.clienteId && !cliente) errs.cliente = 'Ese cliente ya no está disponible; elige otro.'
    setErrores(errs)
    if (Object.keys(errs).length > 0) {
      setIntentos((n) => n + 1)
      return
    }
    const firma = JSON.stringify(form)
    if (intento.current?.firma !== firma) intento.current = { firma, opId: uuidV7(), ids: [], ahora: new Date() }
    const cur = intento.current
    let k = 0
    const idEstable = () => {
      const id = (cur.ids[k] ??= uuidV7())
      k++
      return id
    }
    await enviar(armarDatosPedido(form, ctx, idEstable, cur.ahora), cur.opId, cur.ahora)
  }

  async function decidir(d: DatosPedido, resolucion: Resolucion) {
    const clave = JSON.stringify(resolucion)
    const opId = (decisiones.current[clave] ??= uuidV7())
    await enviar(conResolucion(d, resolucion), opId, new Date())
  }

  function otro() {
    setForm(formVacio())
    setErrores({})
    setBusqueda('')
    setAviso(null)
    setResultado(null)
    intento.current = null
    decisiones.current = {}
  }

  if (resultado?.tipo === 'creado') {
    return (
      <Pagina titulo="Nuevo pedido" volverA="/ventas">
        <Aviso>Pedido creado.</Aviso>
        {resultado.advertencias.length > 0 && (
          <Aviso tono="advertencia">
            <ul className="flex flex-col gap-1">
              {resultado.advertencias.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </Aviso>
        )}
        <div className="flex flex-col gap-3">
          <Boton onClick={otro}>Crear otro pedido</Boton>
          <BotonEnlace to="/ventas" variante="secundario">
            Ir a ventas
          </BotonEnlace>
        </div>
      </Pagina>
    )
  }

  if (resultado?.tipo === 'revision') {
    const d = resultado.datos
    return (
      <Pagina titulo="Nuevo pedido" volverA="/ventas">
        <Aviso tono="advertencia">
          <p className="font-medium">Posible duplicado: ya existe un cliente parecido.</p>
          <p>No se guardó nada. Elige qué hacer.</p>
          <ul className="my-2 flex flex-col gap-3">
            {resultado.candidatos.map((c) => (
              <li key={c.id} className="flex flex-col gap-2">
                <span>
                  {c.nombre ?? 'Sin nombre'}
                  {c.telefono ? ` · ${c.telefono}` : ''}
                  {c.municipio ? ` · ${c.municipio}` : ''}
                </span>
                <Boton disabled={enviando} onClick={() => void decidir(d, { tipo: 'usar_existente', tercero_id: c.id })}>
                  {`Usar a ${c.nombre ?? 'este cliente'}`}
                </Boton>
              </li>
            ))}
          </ul>
          <Boton variante="secundario" disabled={enviando} onClick={() => void decidir(d, { tipo: 'crear_igual' })}>
            Crear de todos modos
          </Boton>
        </Aviso>
        {aviso && <Aviso tono="error">{aviso}</Aviso>}
        <Boton variante="secundario" onClick={() => setResultado(null)}>
          Volver al pedido
        </Boton>
      </Pagina>
    )
  }

  return (
    <Pagina titulo="Nuevo pedido" volverA="/ventas">
      <Aviso tono="info">Los pedidos solo se crean con conexión.</Aviso>
      <form ref={formulario} onSubmit={(e) => void crear(e)} noValidate className="flex flex-col gap-4">
        {catalogo.fase === 'error' && <Aviso tono="error">No se pudo leer el catálogo guardado en el teléfono.</Aviso>}
        {catalogo.fase === 'cargando' && <p role="status">Cargando…</p>}

        <Tarjeta className="flex flex-col gap-3">
          {cliente ? (
            <div className="flex flex-col gap-2">
              <p className="font-medium text-texto">{`Cliente: ${texto(cliente, 'nombre')}`}</p>
              <Boton variante="secundario" onClick={() => poner('clienteId', '')}>
                Cambiar cliente
              </Boton>
            </div>
          ) : form.clienteNuevo ? (
            <div className="flex flex-col gap-3">
              <CampoTexto
                etiqueta="Nombre del cliente"
                autoComplete="off"
                value={form.clienteNuevo.nombre}
                error={errores.nombreCliente}
                onChange={(e) => poner('clienteNuevo', { ...form.clienteNuevo!, nombre: e.target.value })}
              />
              <CampoTexto
                etiqueta="Teléfono del cliente"
                type="tel"
                inputMode="tel"
                value={form.clienteNuevo.telefono}
                error={errores.telefonoCliente}
                onChange={(e) => poner('clienteNuevo', { ...form.clienteNuevo!, telefono: e.target.value })}
              />
              <div className="flex flex-col gap-1.5">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-6 shrink-0"
                    checked={form.clienteNuevo.consentimiento}
                    aria-invalid={errores.consentimiento ? true : undefined}
                    onChange={(e) => poner('clienteNuevo', { ...form.clienteNuevo!, consentimiento: e.target.checked })}
                  />
                  <span className="text-texto">El cliente autoriza el tratamiento de sus datos personales (Ley 1581).</span>
                </label>
                {errores.consentimiento && (
                  <p role="alert" className="text-pequeno font-medium text-peligro">
                    {errores.consentimiento}
                  </p>
                )}
              </div>
              <Boton variante="secundario" onClick={() => poner('clienteNuevo', null)}>
                Usar un cliente existente
              </Boton>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <CampoTexto
                etiqueta="Buscar cliente"
                type="search"
                placeholder="Nombre, teléfono o documento"
                autoComplete="off"
                value={busqueda}
                error={errores.cliente}
                onChange={(e) => setBusqueda(e.target.value)}
              />
              {resultadosBusqueda.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {resultadosBusqueda.map((c) => (
                    <li key={c.id}>
                      <Boton variante="secundario" className="w-full justify-start text-left" onClick={() => elegirCliente(c)}>
                        {texto(c, 'nombre')}
                        {c['telefono'] ? ` · ${texto(c, 'telefono')}` : ''}
                      </Boton>
                    </li>
                  ))}
                </ul>
              )}
              <Boton variante="secundario" onClick={() => poner('clienteNuevo', { nombre: '', telefono: '', consentimiento: false })}>
                Cliente nuevo
              </Boton>
            </div>
          )}
        </Tarjeta>

        <Tarjeta className="flex flex-col gap-3">
          <p className="font-medium text-texto">Artículos</p>
          <ul className="flex flex-col gap-2">
            {articulos.map((a) => {
              const conPrecio = precioLinea(ctx, { articuloId: a.id, cantidad: '1', descuentoPct: '' }) !== null
              return (
                <li key={a.id} className="flex flex-col gap-1">
                  <Boton variante="secundario" disabled={!conPrecio} aria-label={`Agregar ${texto(a, 'nombre')}`} className="w-full justify-start text-left" onClick={() => setForm((f) => agregarArticulo(f, a.id))}>
                    {texto(a, 'nombre')}
                  </Boton>
                  {!conPrecio && <span className="text-pequeno text-texto-secundario">Sin precio</span>}
                </li>
              )
            })}
          </ul>
          {errores.items && (
            <p role="alert" data-error tabIndex={-1} className="text-pequeno font-medium text-peligro">
              {errores.items}
            </p>
          )}
        </Tarjeta>

        {form.lineas.map((l, i) => {
          const e = errores.lineas?.[i]
          const lista = precioLinea(ctx, l)
          const pactado = precioPactado(ctx, l)
          return (
            <Tarjeta key={l.articuloId} className="flex flex-col gap-3">
              <div role="group" aria-label={`Artículo ${i + 1}`} className="flex flex-col gap-3">
                <p className="font-medium text-texto">{nombres[l.articuloId] ?? 'Artículo'}</p>
                <div className="flex gap-2">
                  <label className="flex flex-1 flex-col gap-1 text-pequeno text-texto-secundario">
                    Cantidad
                    <input
                      aria-label={`Cantidad ${i + 1}`}
                      aria-invalid={e?.cantidad ? true : undefined}
                      inputMode="decimal"
                      className="min-h-12 w-full rounded-control border-2 border-borde-fuerte bg-tarjeta px-3 text-cuerpo text-texto"
                      value={l.cantidad}
                      onChange={(ev) => ponerLinea(i, { cantidad: ev.target.value })}
                    />
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-pequeno text-texto-secundario">
                    Descuento %
                    <input
                      aria-label={`Descuento ${i + 1} (%)`}
                      aria-invalid={e?.descuento ? true : undefined}
                      inputMode="decimal"
                      className="min-h-12 w-full rounded-control border-2 border-borde-fuerte bg-tarjeta px-3 text-cuerpo text-texto"
                      value={l.descuentoPct}
                      onChange={(ev) => ponerLinea(i, { descuentoPct: ev.target.value })}
                    />
                  </label>
                </div>
                {e?.cantidad && <p role="alert" className="text-pequeno font-medium text-peligro">{e.cantidad}</p>}
                {e?.descuento && <p role="alert" className="text-pequeno font-medium text-peligro">{e.descuento}</p>}
                {e?.precio && <p role="alert" className="text-pequeno font-medium text-peligro">{e.precio}</p>}
                {lista !== null && (
                  <p className="flex items-baseline gap-2 text-texto-secundario">
                    Precio de lista <Dinero valor={lista} />
                  </p>
                )}
                {lista !== null && pactado !== null && pactado !== lista && (
                  <p className="flex items-baseline gap-2 text-texto-secundario">
                    Precio pactado <Dinero valor={pactado} />
                  </p>
                )}
                <Boton variante="secundario" aria-label={`Quitar artículo ${i + 1}`} onClick={() => {
                    setForm((f) => ({ ...f, lineas: f.lineas.filter((_, j) => j !== i) }))
                    setErrores((er) => ({ ...er, lineas: undefined })) // los índices cambian: los errores ya no corresponden
                  }}>
                  Quitar
                </Boton>
              </div>
            </Tarjeta>
          )
        })}

        <Tarjeta className="flex flex-col gap-4">
          <CampoSelect etiqueta="Entrega" value={form.entregaTipo} onChange={(e) => poner('entregaTipo', e.target.value as Entrega)}>
            {ENTREGAS.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))}
          </CampoSelect>
          <CampoTexto etiqueta="Dirección de entrega" value={form.direccionEntrega} onChange={(e) => poner('direccionEntrega', e.target.value)} />
          <CampoTexto etiqueta="Municipio de entrega" value={form.municipioEntrega} onChange={(e) => poner('municipioEntrega', e.target.value)} />
          <CampoTexto etiqueta="Envío cobrado" inputMode="numeric" value={form.envioCobrado} error={errores.envioCobrado} onChange={(e) => poner('envioCobrado', e.target.value)} />
          <CampoTexto etiqueta="Envío pagado" inputMode="numeric" value={form.envioCosto} error={errores.envioCosto} onChange={(e) => poner('envioCosto', e.target.value)} />
          <CampoTexto etiqueta="Descuento global" inputMode="numeric" value={form.descuentoValor} error={errores.descuentoValor} onChange={(e) => poner('descuentoValor', e.target.value)} />
          <CampoTexto etiqueta="Fecha estimada" type="date" value={form.fechaEstimada} error={errores.fechaEstimada} onChange={(e) => poner('fechaEstimada', e.target.value)} />
          <CampoSelect etiqueta="Origen" value={form.origen} onChange={(e) => poner('origen', e.target.value as Origen)}>
            {ORIGENES.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))}
          </CampoSelect>
          <CampoTexto etiqueta="Referencia (opcional)" value={form.referencia} onChange={(e) => poner('referencia', e.target.value)} />
          <CampoTexto etiqueta="Notas" value={form.notas} onChange={(e) => poner('notas', e.target.value)} />
        </Tarjeta>

        <Tarjeta role="region" aria-label="Totales del pedido" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between"><span>Subtotal</span><Dinero valor={totales.subtotal} /></div>
          {totales.descuentoValor > 0 && <div className="flex items-baseline justify-between"><span>Descuento global</span><Dinero valor={-totales.descuentoValor} /></div>}
          {totales.impuestos > 0 && <div className="flex items-baseline justify-between"><span>Impuestos</span><Dinero valor={totales.impuestos} /></div>}
          {totales.envioCobrado > 0 && <div className="flex items-baseline justify-between"><span>Envío cobrado</span><Dinero valor={totales.envioCobrado} /></div>}
          <div className="flex items-baseline justify-between font-medium"><span>Total</span><Dinero valor={totales.total} /></div>
        </Tarjeta>

        {aviso && <Aviso tono="error">{aviso}</Aviso>}
        <Boton type="submit" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear pedido'}
        </Boton>
      </form>
    </Pagina>
  )
}
