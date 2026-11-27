import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCatalogo } from '../../application/catalogo/contexto'
import { MEDIOS_PAGO } from '../../application/compras/compras'
import {
  ETIQUETA_ESTADO,
  acciones,
  armarCancelacion,
  armarPago,
  armarRecepcion,
  construirVista,
  formRecepcionVacio,
  ordenTrasCancelar,
  ordenTrasPagar,
  ordenTrasRecibir,
  useOrdenes,
  validarMotivo,
  validarPago,
  validarRecepcion,
  type ErroresPago,
  type ErroresRecepcion,
  type FormPago,
  type FormRecepcion,
  type ResultadoRecibir,
  type VistaOrden,
} from '../../application/compras/ordenes'
import { useTerceros } from '../../application/terceros/terceros'
import type { Fila } from '../../infra/db/db'
import { ErrorDominio, RequiereConexionError, type OpNueva, type ResultadoCommit } from '../../infra/sync/writer'
import { formatCOP, formatCantidad, hoyBogota } from '../../lib/formato'
import { uuidV7 } from '../../lib/uuid'
import { Aviso } from '../componentes/Aviso'
import { Boton, CLASES_ENLACE } from '../componentes/Boton'
import { CampoTexto } from '../componentes/CampoTexto'
import { Chips } from '../componentes/Chips'
import { Dinero } from '../componentes/Dinero'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { FilaLista } from '../componentes/FilaLista'
import { Pagina } from '../componentes/Pagina'
import { Tarjeta } from '../componentes/Tarjeta'
import { texto } from '../catalogo/campos'
import { usePendientesCtx } from '../pendientes/contexto'
import { fechaLegible } from './Compras'

type Panel = 'recibir' | 'pagar' | 'cancelar' | null
type Mensaje = { tono: 'info' | 'advertencia' | 'error'; contenido: ReactNode }

const SIN_SUBIR = (
  <>
    {' '}
    Se sube cuando pulses «Subir seleccionados» en{' '}
    <Link to="/pendientes" className={CLASES_ENLACE}>
      Pendientes
    </Link>
    .
  </>
)

const aPesos = (n: number) => new Intl.NumberFormat('es-CO').format(Math.max(0, Math.floor(n)))

/** Detalle de una compra o encargo: recibir (parcial), pagar y cancelar (RF-COM-03/05/08, RN-COM-03, [E8]). */
export function CompraDetalle() {
  const { id = '' } = useParams()
  const { db, escritor } = usePendientesCtx()
  const carga = useOrdenes(db)
  const terceros = useTerceros(db)
  const catalogo = useCatalogo()
  const [panel, setPanel] = useState<Panel>(null)
  const [mensaje, setMensaje] = useState<Mensaje | null>(null)
  const [enviando, setEnviando] = useState(false)

  const articulos = useMemo(
    () => (catalogo.fase === 'listo' ? new Map(catalogo.datos.articulos.map((a) => [a.id, a])) : new Map<string, Fila>()),
    [catalogo],
  )
  const listo = carga.fase === 'listo' && terceros.fase === 'listo' && catalogo.fase !== 'cargando'

  if (carga.fase === 'error') {
    return (
      <Pagina titulo="Compra" volverA="/compras">
        <Aviso tono="error">No se pudo leer la compra guardada en este teléfono.</Aviso>
      </Pagina>
    )
  }
  if (!listo || carga.fase !== 'listo' || terceros.fase !== 'listo') {
    return (
      <Pagina titulo="Compra" volverA="/compras">
        <p role="status">Cargando…</p>
      </Pagina>
    )
  }
  const orden = carga.ordenes.find((o) => o.id === id && !o['deleted_at'])
  if (!orden) {
    return (
      <Pagina titulo="Compra" volverA="/compras">
        <Aviso tono="advertencia">No encontramos esta compra en este teléfono. Puede que aún no se haya sincronizado.</Aviso>
      </Pagina>
    )
  }

  const ordenId = orden.id
  const vista = construirVista(orden, carga.outbox)
  const quePuede = acciones(vista)
  const proveedor = terceros.terceros.find((t) => t.id === vista.proveedorId)
  const estado = ETIQUETA_ESTADO[vista.estado] ?? { texto: vista.estado || 'Sin estado', tono: 'neutro' as const }
  const nombreArticulo = (articuloId: string) => texto(articulos.get(articuloId) ?? { id: '' }, 'nombre') || 'Artículo sin nombre'
  const infoArticulos = Object.fromEntries([...articulos].map(([k, a]) => [k, { controla_vencimiento: Boolean(a['controla_vencimiento']) }]))
  const recepciones = (Array.isArray(orden['recepciones']) ? orden['recepciones'] : []) as Fila[]
  const pagos = (Array.isArray(orden['pagos']) ? orden['pagos'] : []) as Fila[]

  /**
   * Envía la op; si se aplicó en línea, suma el cambio a la fila local que haya AHORA en Dexie (no a la copia del render,
   * que pudo quedar vieja si llegó un pull mientras se esperaba al servidor) para que la pantalla lo muestre sin esperar.
   */
  async function enviar(op: OpNueva, alAplicar: (actual: Fila, r: ResultadoCommit & { estado: 'aplicada' }) => Fila, textos: { ok: string; guardado: string }) {
    if (!escritor) {
      setMensaje({ tono: 'error', contenido: 'La aplicación aún no está lista. Intenta de nuevo.' })
      return
    }
    setEnviando(true)
    try {
      const r = await escritor.commit(op)
      if (r.estado === 'aplicada') {
        try {
          await db.transaction('rw', db.ordenes_compra, async () => {
            const actual = await db.ordenes_compra.get(ordenId)
            if (actual) await db.ordenes_compra.put(alAplicar(actual, r))
          })
          setMensaje({ tono: 'info', contenido: textos.ok })
        } catch {
          // El servidor ya lo aplicó: no se reenvía. Solo falló guardar la copia local.
          setMensaje({ tono: 'advertencia', contenido: 'El servidor lo aceptó, pero no se pudo actualizar esta pantalla. Pulsa «Actualizar» para verlo.' })
        }
      } else {
        setMensaje({
          tono: 'advertencia',
          contenido: (
            <>
              {textos.guardado}
              {SIN_SUBIR}
              {r.estado === 'encolada' && r.aviso ? ` ${r.aviso}` : ''}
            </>
          ),
        })
      }
      setPanel(null)
    } catch (err) {
      if (err instanceof RequiereConexionError) setMensaje({ tono: 'error', contenido: 'Requiere conexión. Conéctate para hacer este cambio.' })
      else setMensaje({ tono: 'error', contenido: err instanceof ErrorDominio ? err.message : 'No se pudo guardar. Intenta de nuevo.' })
    } finally {
      setEnviando(false)
    }
  }

  // Un rechazo del servidor sale dentro del panel abierto, junto al botón que se pulsó (en 360 px el banner de arriba no se ve).
  const errorEnPanel = mensaje?.tono === 'error' && panel !== null
  const avisoError = errorEnPanel ? <Aviso tono="error">{mensaje.contenido}</Aviso> : null

  const abrir = (p: Exclude<Panel, null>) => {
    setMensaje(null)
    setPanel((actual) => (actual === p ? null : p))
  }

  return (
    <Pagina titulo="Compra" volverA="/compras">
      <Tarjeta className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{proveedor ? String(proveedor['nombre'] ?? '') : 'Proveedor sin nombre'}</span>
            <span className="text-pequeno text-texto-secundario">
              {fechaLegible(vista.fecha)}
              {vista.modalidad === 'encargo' && orden['fecha_esperada'] ? ` · Esperada ${fechaLegible(orden['fecha_esperada'])}` : ''}
            </span>
          </div>
          <EtiquetaEstado tono={estado.tono}>{estado.texto}</EtiquetaEstado>
        </div>
        <div className="flex justify-between gap-3">
          <section aria-label="Total de la compra" className="flex flex-col">
            <span className="text-pequeno text-texto-secundario">Total</span>
            <Dinero valor={vista.total} className="text-seccion" />
          </section>
          <section aria-label="Saldo por pagar" className="flex flex-col items-end">
            <span className="text-pequeno text-texto-secundario">Saldo por pagar</span>
            <Dinero valor={vista.estado === 'cancelada' ? 0 : vista.saldo} className="text-seccion" />
          </section>
        </div>
      </Tarjeta>

      {vista.opsSinSubir > 0 && (
        <Aviso tono="advertencia">
          {`Hay ${vista.opsSinSubir} ${vista.opsSinSubir === 1 ? 'operación' : 'operaciones'} de esta compra sin subir. Súbelas en `}
          <Link to="/pendientes" className={CLASES_ENLACE}>
            Pendientes
          </Link>
          .
        </Aviso>
      )}
      {vista.ordenSinSubir && (
        <Aviso tono="advertencia">
          Sube primero esta compra en{' '}
          <Link to="/pendientes" className={CLASES_ENLACE}>
            Pendientes
          </Link>
          . Hasta entonces no se puede recibir, pagar ni cancelar.
        </Aviso>
      )}
      {mensaje && !errorEnPanel && <Aviso tono={mensaje.tono}>{mensaje.contenido}</Aviso>}

      <ul aria-label="Artículos" className="rounded-tarjeta bg-superficie px-4">
        {vista.items.map((it) => (
          <FilaLista key={it.id} className="py-2">
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{nombreArticulo(it.articuloId)}</span>
              <span className="text-pequeno text-texto-secundario">{`Recibido ${formatCantidad(it.recibido)} de ${formatCantidad(it.pedido)}`}</span>
              {vista.estado !== 'cancelada' && <span className="text-pequeno text-texto-secundario">{`Faltan ${formatCantidad(it.pendiente)}`}</span>}
            </span>
            <Dinero valor={it.pedido * it.costo} className="shrink-0 text-seccion" />
          </FilaLista>
        ))}
      </ul>

      {pagos.length > 0 && (
        <ul aria-label="Pagos" className="rounded-tarjeta bg-superficie px-4">
          {pagos.map((p) => (
            <FilaLista key={p.id} className="py-2">
              <span className="flex flex-col">
                <span className="font-semibold">{MEDIOS_PAGO.find((m) => m.valor === p['medio'])?.texto ?? String(p['medio'] ?? 'Pago')}</span>
                <span className="text-pequeno text-texto-secundario">{fechaLegible(p['fecha'])}</span>
              </span>
              <Dinero valor={Number(p['valor'])} className="shrink-0 text-seccion" />
            </FilaLista>
          ))}
        </ul>
      )}
      {recepciones.length > 0 && <p className="text-pequeno text-texto-secundario">{`Recepciones hechas: ${recepciones.length}.`}</p>}

      <div className="flex flex-col gap-3">
        {quePuede.recibir && <Boton variante={panel === 'recibir' ? 'secundario' : 'primario'} onClick={() => abrir('recibir')}>Recibir mercancía</Boton>}
        {quePuede.pagar && <Boton variante="secundario" onClick={() => abrir('pagar')}>Registrar pago</Boton>}
        {quePuede.cancelar && <Boton variante="peligro" onClick={() => abrir('cancelar')}>Cancelar compra</Boton>}
      </div>

      {panel === 'recibir' && quePuede.recibir && (
        <PanelRecibir
          vista={vista}
          nombreArticulo={nombreArticulo}
          infoArticulos={infoArticulos}
          articulos={articulos}
          enviando={enviando}
          avisoError={avisoError}
          catalogoError={catalogo.fase === 'error'}
          alEnviar={(datos) =>
            void enviar(
              { tipo: 'orden_compra.recibir', datos },
              (actual, r) => ordenTrasRecibir(actual, datos, r.resultado as ResultadoRecibir | undefined),
              { ok: 'Recepción registrada.', guardado: 'Recepción guardada en este teléfono.' },
            )
          }
        />
      )}
      {panel === 'pagar' && quePuede.pagar && (
        <PanelPagar
          vista={vista}
          enviando={enviando}
          avisoError={avisoError}
          alEnviar={(datos) =>
            void enviar({ tipo: 'orden_compra.pagar', datos }, (actual) => ordenTrasPagar(actual, datos), { ok: 'Pago registrado.', guardado: 'Pago guardado en este teléfono.' })
          }
        />
      )}
      {panel === 'cancelar' && quePuede.cancelar && (
        <PanelCancelar
          vista={vista}
          enviando={enviando}
          avisoError={avisoError}
          alCerrar={() => setPanel(null)}
          alEnviar={(datos) =>
            void enviar({ tipo: 'orden_compra.cancelar', datos }, (actual) => ordenTrasCancelar(actual), { ok: 'Compra cancelada.', guardado: 'Cancelación guardada en este teléfono.' })
          }
        />
      )}
    </Pagina>
  )
}

function PanelRecibir({
  vista,
  nombreArticulo,
  infoArticulos,
  articulos,
  enviando,
  avisoError,
  catalogoError,
  alEnviar,
}: {
  vista: VistaOrden
  nombreArticulo: (id: string) => string
  infoArticulos: Record<string, { controla_vencimiento: boolean }>
  articulos: Map<string, Fila>
  enviando: boolean
  avisoError: ReactNode
  catalogoError: boolean
  alEnviar: (datos: ReturnType<typeof armarRecepcion>) => void
}) {
  const [form, setForm] = useState<FormRecepcion>(() => formRecepcionVacio(vista, hoyBogota()))
  const [errores, setErrores] = useState<ErroresRecepcion>({})
  const ponerLinea = (itemId: string, parcial: Partial<FormRecepcion['lineas'][string]>) =>
    setForm((f) => ({ ...f, lineas: { ...f.lineas, [itemId]: { ...(f.lineas[itemId] ?? { cantidad: '', lote: '', vencimiento: '' }), ...parcial } } }))

  function guardar(e: React.FormEvent) {
    e.preventDefault()
    const errs = validarRecepcion(form, vista, infoArticulos, hoyBogota())
    setErrores(errs)
    if (Object.keys(errs).length > 0) return
    alEnviar(armarRecepcion(form, vista, uuidV7))
  }

  return (
    <form aria-label="Recepción" onSubmit={guardar} noValidate className="flex flex-col gap-4">
      <Aviso tono="info">Funciona sin conexión: si no hay señal, se guarda en este teléfono y la subes después.</Aviso>
      {catalogoError && (
        <Aviso tono="advertencia">No se pudo leer el catálogo guardado en este teléfono: aquí no se comprueba el vencimiento de los artículos que lo exigen y, si falta, el servidor rechazará la recepción.</Aviso>
      )}
      {vista.items
        .filter((i) => i.pendiente > 0)
        .map((it) => {
          const nombre = nombreArticulo(it.articuloId)
          const e = errores.lineas?.[it.id] ?? {}
          const a = articulos.get(it.articuloId)
          const vence = Boolean(a?.['controla_vencimiento'])
          const lote = vence || Boolean(a?.['controla_lote'])
          return (
            <Tarjeta key={it.id} className="flex flex-col gap-4">
              <CampoTexto
                etiqueta={`Cantidad recibida: ${nombre}`}
                inputMode="decimal"
                autoComplete="off"
                ayuda={`Faltan ${formatCantidad(it.pendiente)}`}
                value={form.lineas[it.id]?.cantidad ?? ''}
                onChange={(ev) => ponerLinea(it.id, { cantidad: ev.target.value })}
                error={e.cantidad}
              />
              {vence && (
                <CampoTexto etiqueta={`Vencimiento: ${nombre}`} type="date" value={form.lineas[it.id]?.vencimiento ?? ''} onChange={(ev) => ponerLinea(it.id, { vencimiento: ev.target.value })} error={e.vencimiento} />
              )}
              {lote && <CampoTexto etiqueta={`Lote: ${nombre} (opcional)`} autoComplete="off" value={form.lineas[it.id]?.lote ?? ''} onChange={(ev) => ponerLinea(it.id, { lote: ev.target.value })} />}
            </Tarjeta>
          )
        })}
      <CampoTexto etiqueta="Fecha de recepción" type="date" max={hoyBogota()} value={form.fecha} onChange={(ev) => setForm((f) => ({ ...f, fecha: ev.target.value }))} error={errores.fecha} />
      {errores.general && (
        <p role="alert" className="text-pequeno font-medium text-peligro">
          {errores.general}
        </p>
      )}
      {avisoError}
      <Boton type="submit" disabled={enviando}>
        {enviando ? 'Guardando…' : 'Registrar recepción'}
      </Boton>
    </form>
  )
}

function PanelPagar({ vista, enviando, avisoError, alEnviar }: { vista: VistaOrden; enviando: boolean; avisoError: ReactNode; alEnviar: (datos: ReturnType<typeof armarPago>) => void }) {
  const [form, setForm] = useState<FormPago>(() => ({ valor: aPesos(vista.saldo), medio: 'efectivo', fecha: hoyBogota() }))
  const [errores, setErrores] = useState<ErroresPago>({})

  function guardar(e: React.FormEvent) {
    e.preventDefault()
    const errs = validarPago(form, vista, hoyBogota())
    setErrores(errs)
    if (Object.keys(errs).length > 0) return
    alEnviar(armarPago(form, vista, uuidV7))
  }

  return (
    <form aria-label="Pago" onSubmit={guardar} noValidate className="flex flex-col gap-4">
      <Aviso tono="info">Funciona sin conexión: si no hay señal, se guarda en este teléfono y lo subes después.</Aviso>
      <CampoTexto
        etiqueta="Valor del pago"
        inputMode="numeric"
        autoComplete="off"
        ayuda={`Saldo por pagar: ${formatCOP(vista.saldo)}. Puedes pagar menos y completar después.`}
        value={form.valor}
        onChange={(ev) => setForm((f) => ({ ...f, valor: ev.target.value }))}
        error={errores.valor}
      />
      <Chips
        etiqueta="Medio de pago"
        opciones={MEDIOS_PAGO.map((m) => m.texto)}
        valor={MEDIOS_PAGO.find((m) => m.valor === form.medio)?.texto ?? ''}
        alCambiar={(t) => setForm((f) => ({ ...f, medio: MEDIOS_PAGO.find((m) => m.texto === t)?.valor ?? 'efectivo' }))}
        error={errores.medio}
      />
      <CampoTexto etiqueta="Fecha del pago" type="date" max={hoyBogota()} value={form.fecha} onChange={(ev) => setForm((f) => ({ ...f, fecha: ev.target.value }))} error={errores.fecha} />
      {avisoError}
      <Boton type="submit" disabled={enviando}>
        {enviando ? 'Guardando…' : 'Guardar pago'}
      </Boton>
    </form>
  )
}

function PanelCancelar({
  vista,
  enviando,
  avisoError,
  alEnviar,
  alCerrar,
}: {
  vista: VistaOrden
  enviando: boolean
  avisoError: ReactNode
  alEnviar: (datos: ReturnType<typeof armarCancelacion>) => void
  alCerrar: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | undefined>()

  function confirmar(e: React.FormEvent) {
    e.preventDefault()
    const err = validarMotivo(motivo)
    setError(err)
    if (!err) alEnviar(armarCancelacion(vista, motivo))
  }

  return (
    <form aria-label="Cancelación" onSubmit={confirmar} noValidate className="flex flex-col gap-4">
      {vista.pagado > 0 && (
        <Aviso tono="advertencia">{`Esta compra ya tiene ${formatCOP(vista.pagado)} pagados. Cancelar no los devuelve: el pago queda registrado y el dinero se recupera aparte.`}</Aviso>
      )}
      <CampoTexto etiqueta="Motivo de la cancelación" autoComplete="off" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} error={error} />
      {avisoError}
      <Boton type="submit" variante="peligro" disabled={enviando}>
        {enviando ? 'Cancelando…' : 'Confirmar cancelación'}
      </Boton>
      <Boton variante="secundario" onClick={alCerrar}>
        No cancelar
      </Boton>
    </form>
  )
}
