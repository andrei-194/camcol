import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useCatalogo, useCatalogoCtx } from '../../application/catalogo/contexto'
import { useTerceros } from '../../application/terceros/terceros'
import {
  accionesPedido,
  armarCambioEstado,
  armarCobro,
  armarEdicionEnvio,
  armarEdicionItems,
  construirVistaPedido,
  faltaParaFinalizar,
  formCobroDe,
  formEnvioDe,
  lineasEdicionDe,
  MEDIOS_COBRO,
  mensajeErrorOp,
  pedidoTrasCobro,
  pedidoTrasEnvio,
  pedidoTrasEstado,
  pedidoTrasItems,
  textoEvento,
  validarCobro,
  validarEnvio,
  validarLineasEdicion,
  validarMotivoPedido,
  type DatosCobro,
  type FormCobro,
  type FormEnvio,
  type LineaEdicion,
  type VistaPedido,
} from '../../application/ventas/detalle'
import { ETIQUETA_ESTADO_VENTA, usePedidos } from '../../application/ventas/lista'
import type { CaminoDB, Fila } from '../../infra/db/db'
import { leerHistorialPedido, type EventoPedido } from '../../infra/supabase/historial'
import { ErrorDominio, RequiereConexionError, type OpNueva } from '../../infra/sync/writer'
import { formatCOP, formatCantidad, hoyBogota } from '../../lib/formato'
import { uuidV7 } from '../../lib/uuid'
import { Aviso } from '../componentes/Aviso'
import { Boton } from '../componentes/Boton'
import { CampoTexto } from '../componentes/CampoTexto'
import { Chips } from '../componentes/Chips'
import { Dinero } from '../componentes/Dinero'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { Pagina } from '../componentes/Pagina'
import { Tarjeta } from '../componentes/Tarjeta'
import { CampoSelect, texto } from '../catalogo/campos'
import { fechaLegible } from '../compras/Compras'
import { usePendientesCtx } from '../pendientes/contexto'

type Panel = 'cancelar' | 'devolver' | 'items' | 'envio' | 'cobro' | 'cobrarYFinalizar' | 'finalizar' | null
const ENTREGAS: Record<string, string> = { transportadora: 'Transportadora', propia: 'Entrega propia', recoge: 'Recoge el cliente' }
const MEDIOS: Record<string, string> = Object.fromEntries(MEDIOS_COBRO.map((m) => [m.valor, m.texto]))
const SIN_CONEXION = 'Esta acción requiere conexión. Conéctate e intenta de nuevo.'
const COBRO_REGISTRADO = 'Cobro registrado.'
const COBRO_INCIERTO = 'Se perdió la conexión y no sabemos si el cobro quedó registrado. Revisa los cobros; si reintentas desde aquí no se duplica.'

const FINALIZAR_INCIERTO = 'Se perdió la conexión y no sabemos si el pedido quedó finalizado. Revisa el estado; si reintentas desde aquí no se descuenta dos veces.'
const COBRADO_SIN_FINALIZAR = 'El cobro quedó registrado, pero el pedido no se finalizó. '
const AVISO_FINALIZAR = 'Al finalizar se descuenta el inventario y el pedido queda cerrado; solo se deshace con una devolución.'

/** Cobro enviado sin respuesta. Vive fuera de la pantalla para que cerrar el panel o salir no genere otro pago. */
interface CobroSinConfirmar {
  datos: DatosCobro
  opId: string
}
const porBase = new WeakMap<CaminoDB, Map<string, CobroSinConfirmar>>()
function cobrosSinConfirmar(db: CaminoDB): Map<string, CobroSinConfirmar> {
  let mapa = porBase.get(db)
  if (!mapa) porBase.set(db, (mapa = new Map()))
  return mapa
}

type CargaHistorial = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; eventos: EventoPedido[] }

/**
 * Detalle del pedido de venta (T-M4-05a, CAM-58): acciones por estado, envío, ítems, cobros e historial.
 * Todo cambio es una op de CAM-115 y solo con conexión (D-009); el servidor decide y la pantalla muestra lo que contesta.
 * El cobro (`pago.cobrar`) es de T-M4-06. «Registrar cobro y finalizar» (T-M4-05b) son dos ops en orden (D-027):
 * si la finalización falla, el cobro queda y el pedido sigue `confirmado` con «Finalizar pedido».
 */
export function PedidoDetalle({ leerHistorial = leerHistorialPedido }: { leerHistorial?: (pedidoId: string) => Promise<EventoPedido[]> } = {}) {
  const { id = '' } = useParams()
  const { db, escritor } = usePendientesCtx()
  const { refrescar } = useCatalogoCtx()
  const carga = usePedidos(db)
  const terceros = useTerceros(db)
  const catalogo = useCatalogo()
  const [panel, setPanel] = useState<Panel>(null)
  // `origen`: el panel desde el que se envió (null = botón directo), para no mostrar el error en otro panel.
  const [mensaje, setMensaje] = useState<{ tono: 'info' | 'error'; texto: string; origen?: Panel } | null>(null)
  // Mismo `op_id` al reintentar la misma operación: si el servidor ya la aplicó y se perdió la respuesta, contesta `ya_aplicada`.
  const intento = useRef<{ firma: string; opId: string } | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [historial, setHistorial] = useState<CargaHistorial>({ fase: 'cargando' })

  const cargarHistorial = useCallback(() => {
    leerHistorial(id).then((eventos) => setHistorial({ fase: 'listo', eventos }), () => setHistorial({ fase: 'error' }))
  }, [id, leerHistorial])
  useEffect(() => {
    cargarHistorial()
  }, [cargarHistorial])

  const articulos = useMemo(() => (catalogo.fase === 'listo' ? catalogo.datos.articulos : []), [catalogo])
  const nombreArticulo = (articuloId: string) => texto(articulos.find((a) => a.id === articuloId) ?? { id: '' }, 'nombre') || `Artículo ${articuloId.slice(0, 6)}`

  if (carga.fase === 'error') {
    return (
      <Pagina titulo="Pedido" volverA="/ventas">
        <Aviso tono="error">No se pudo leer el pedido guardado en este teléfono.</Aviso>
      </Pagina>
    )
  }
  if (carga.fase !== 'listo' || terceros.fase === 'cargando') {
    return (
      <Pagina titulo="Pedido" volverA="/ventas">
        <p role="status">Cargando…</p>
      </Pagina>
    )
  }
  const fila = carga.pedidos.find((p) => p.id === id && !p['deleted_at'])
  if (!fila) {
    return (
      <Pagina titulo="Pedido" volverA="/ventas">
        <Aviso tono="advertencia">No encontramos este pedido en este teléfono. Puede que aún no se haya sincronizado.</Aviso>
      </Pagina>
    )
  }

  const vista = construirVistaPedido(fila)
  const quePuede = accionesPedido(vista.estado)
  const cliente = terceros.fase === 'listo' ? terceros.terceros.find((t) => t.id === vista.clienteId) : undefined
  const etiqueta = ETIQUETA_ESTADO_VENTA[vista.estado] ?? { texto: vista.estado || 'Sin estado', tono: 'neutro' as const }

  /**
   * Envía la op solo con conexión; si se aplicó, suma el cambio a la fila que haya AHORA en Dexie y pide el pull.
   * Contesta si quedó aplicada. `trasCobro`: sigue a un cobro ya registrado, y sus errores lo dicen.
   * `dejarAbierto`: el panel no se cierra porque falta otra op.
   */
  async function enviar(
    op: Omit<OpNueva, 'soloEnLinea' | 'opId'>,
    alAplicar: (actual: Fila, resultado: Fila) => Fila,
    ok: string,
    { origen = null, trasCobro = false, dejarAbierto = false }: { origen?: Panel; trasCobro?: boolean; dejarAbierto?: boolean } = {},
  ): Promise<boolean> {
    const antes = trasCobro ? COBRADO_SIN_FINALIZAR : ''
    const fallo = (textoError: string) => {
      setMensaje({ tono: 'error', texto: `${antes}${textoError}`, origen })
      return false
    }
    if (!escritor) return fallo('La aplicación aún no está lista. Intenta de nuevo.')
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return fallo(SIN_CONEXION)
    setEnviando(true)
    setMensaje(null)
    const cobro = op.tipo === 'pago.cobrar' ? (op.datos as DatosCobro) : null
    const firma = JSON.stringify([op.tipo, op.datos])
    const pendiente = cobro ? cobrosSinConfirmar(db).get(id) : undefined
    if (pendiente && JSON.stringify([op.tipo, pendiente.datos]) === firma) intento.current = { firma, opId: pendiente.opId }
    else if (intento.current?.firma !== firma) intento.current = { firma, opId: uuidV7() }
    const opId = intento.current.opId
    const finaliza = op.tipo === 'pedido_venta.cambiar_estado' && (op.datos as { estado?: string }).estado === 'finalizado'
    const sinRespuesta = () => {
      if (!cobro && !finaliza) return fallo(SIN_CONEXION)
      if (cobro) cobrosSinConfirmar(db).set(id, { datos: cobro, opId })
      void refrescar().catch(() => undefined)
      // No se sabe si finalizó: no se puede afirmar que no.
      setMensaje({ tono: 'error', texto: cobro ? COBRO_INCIERTO : `${trasCobro ? 'El cobro quedó registrado. ' : ''}${FINALIZAR_INCIERTO}`, origen })
      return false
    }
    try {
      const r = await escritor.commit({ ...op, soloEnLinea: true, opId })
      if (r.estado !== 'aplicada') return sinRespuesta()
      intento.current = null
      if (cobro) cobrosSinConfirmar(db).delete(id)
      try {
        await db.transaction('rw', db.pedidos_venta, async () => {
          const actual = await db.pedidos_venta.get(id)
          if (actual) await db.pedidos_venta.put(alAplicar(actual, (r.resultado ?? {}) as Fila))
        })
        setMensaje({ tono: 'info', texto: ok })
      } catch {
        setMensaje({ tono: 'info', texto: `${ok} Para verlo al día, usa «Actualizar datos» en Ajustes.` })
      }
      if (!dejarAbierto) setPanel(null)
      cargarHistorial()
      void refrescar().catch(() => undefined)
      return true
    } catch (err) {
      if (err instanceof RequiereConexionError) return sinRespuesta()
      else if (err instanceof ErrorDominio) {
        // El id del pago ya existe: el intento anterior sí entró, aunque su respuesta se perdió.
        if (cobro && err.codigo === 'E_DUPLICADO') {
          cerrarCobro('El intento anterior sí quedó registrado. Revisa los cobros antes de registrar otro.')
          return true // el pago entró: si venía de «Cobrar y finalizar», el servidor decide si ya alcanza
        }
        // PLAN §4.3: un reintento puede responder así aunque el cobro sí entró; se relee el pedido.
        if (cobro && (err.codigo === 'E_SOBREPAGO' || err.codigo === 'E_ESTADO')) {
          await refrescar().catch(() => undefined)
          const actual = await db.pedidos_venta.get(id)
          if (actual && construirVistaPedido(actual).cobros.some((c) => c.id === cobro.id)) {
            cerrarCobro(COBRO_REGISTRADO)
            return true
          }
        }
        // PLAN §4.3: un reintento (o el otro socio) puede responder E_ESTADO con el pedido ya finalizado.
        if (finaliza && err.codigo === 'E_ESTADO') {
          await refrescar().catch(() => undefined)
          if ((await db.pedidos_venta.get(id))?.['estado'] === 'finalizado') {
            intento.current = null
            setMensaje({ tono: 'info', texto: ok })
            setPanel(null)
            cargarHistorial()
            return true
          }
        }
        fallo(mensajeErrorOp(err.codigo, err.message))
        // El pedido cambió en otro lado: se trae lo vigente para que los botones y el estado se pongan al día.
        if (['E_ESTADO', 'E_REF', 'E_SOBREPAGO', 'E_PAGO', 'E_ENVIO'].includes(err.codigo)) {
          cargarHistorial()
          void refrescar().catch(() => undefined)
        }
      } else fallo('No se pudo guardar. Intenta de nuevo.')
      return false
    } finally {
      setEnviando(false)
    }
  }

  /** El cobro pendiente quedó confirmado: se olvida el intento, se cierra el panel y se pide lo vigente. */
  function cerrarCobro(aviso: string) {
    cobrosSinConfirmar(db).delete(id)
    intento.current = null
    setPanel(null)
    setMensaje({ tono: 'info', texto: aviso })
    cargarHistorial()
    void refrescar().catch(() => undefined)
  }
  const yaLlego = (pagoId: string) => vista.cobros.some((c) => c.id === pagoId)

  const finalizar = (ok: string, opciones: { origen?: Panel; trasCobro?: boolean } = {}) =>
    enviar({ tipo: 'pedido_venta.cambiar_estado', datos: armarCambioEstado(id, 'finalizado') }, (actual, r) => pedidoTrasEstado(actual, r), ok, opciones)
  const cobrar = (datos: DatosCobro, opciones: { origen: Panel; dejarAbierto?: boolean }) =>
    enviar({ tipo: 'pago.cobrar', datos }, (actual, r) => pedidoTrasCobro(actual, datos, r), COBRO_REGISTRADO, opciones)
  const finalizarTrasCobro = async () => {
    await finalizar('Cobro registrado y pedido finalizado.', { trasCobro: true })
    setPanel(null)
  }
  /** RF-PAG-01, D-027: el cobro y, solo si entró, la finalización. */
  async function cobrarYFinalizar(datos: DatosCobro) {
    if (await cobrar(datos, { origen: 'cobrarYFinalizar', dejarAbierto: true })) await finalizarTrasCobro()
  }

  const cambiarEstado = (estado: 'confirmado' | 'cancelado' | 'devuelto', motivo = '', origen: Panel = null) =>
    enviar(
      { tipo: 'pedido_venta.cambiar_estado', datos: armarCambioEstado(id, estado, motivo) },
      (actual, r) => pedidoTrasEstado(actual, r),
      estado === 'confirmado' ? 'Pedido confirmado.' : estado === 'cancelado' ? 'Pedido cancelado.' : 'Devolución registrada.',
      { origen },
    )

  const abrir = (p: Exclude<Panel, null>) => {
    const pendiente = p === 'cobro' || p === 'cobrarYFinalizar' ? cobrosSinConfirmar(db).get(id) : undefined
    if (pendiente && yaLlego(pendiente.datos.id)) return cerrarCobro(COBRO_REGISTRADO)
    setMensaje(null)
    setPanel((a) => (a === p ? null : p))
  }
  // Un pull puede cerrar el panel abierto (el pedido cambió de estado): entonces el error sale arriba.
  const panelVisible =
    panel === 'cobro' ? quePuede.cobrar
    : panel === 'cobrarYFinalizar' || panel === 'finalizar' ? quePuede.finalizar
    : panel === 'items' ? quePuede.editarItems
    : panel === 'envio' ? quePuede.envio !== 'nada'
    : panel !== null
  const errorEnPanel = mensaje?.tono === 'error' && panelVisible && mensaje.origen === panel ? <Aviso tono="error">{mensaje.texto}</Aviso> : null

  return (
    <Pagina titulo="Pedido" volverA="/ventas">
      <Tarjeta className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{cliente ? String(cliente['nombre'] ?? '') : 'Cliente sin nombre'}</span>
            <span className="text-pequeno text-texto-secundario">{fechaLegible(vista.fecha)}</span>
          </div>
          <EtiquetaEstado tono={etiqueta.tono}>{etiqueta.texto}</EtiquetaEstado>
        </div>
        <div className="flex justify-between gap-3">
          <section aria-label="Total del pedido" className="flex flex-col">
            <span className="text-pequeno text-texto-secundario">Total</span>
            <Dinero valor={vista.total} className="text-seccion" />
          </section>
          {vista.porReembolsar > 0 ? (
            <section aria-label="Por reembolsar" className="flex flex-col items-end">
              <span className="text-pequeno text-texto-secundario">Por reembolsar</span>
              <Dinero valor={vista.porReembolsar} className="text-seccion" />
            </section>
          ) : (
            <section aria-label="Saldo por cobrar" className="flex flex-col items-end">
              <span className="text-pequeno text-texto-secundario">Saldo por cobrar</span>
              <Dinero valor={vista.estado === 'cancelado' || vista.estado === 'devuelto' ? 0 : vista.saldo} className="text-seccion" />
            </section>
          )}
        </div>
      </Tarjeta>

      {mensaje && !errorEnPanel && <Aviso tono={mensaje.tono}>{mensaje.texto}</Aviso>}

      <div className="flex flex-col gap-3">
        {quePuede.confirmar && (
          <Boton disabled={enviando} onClick={() => void cambiarEstado('confirmado')}>
            {enviando ? 'Confirmando…' : 'Confirmar pedido'}
          </Boton>
        )}
        {quePuede.finalizar && (vista.saldo > 0
          ? <Boton disabled={enviando} onClick={() => abrir('cobrarYFinalizar')}>Registrar cobro y finalizar</Boton>
          : <Boton disabled={enviando} onClick={() => abrir('finalizar')}>Finalizar pedido</Boton>)}
        {quePuede.cobrar && vista.saldo > 0 && <Boton variante="secundario" disabled={enviando} onClick={() => abrir('cobro')}>Registrar cobro</Boton>}
        {quePuede.editarItems && <Boton variante="secundario" disabled={enviando} onClick={() => abrir('items')}>Editar ítems</Boton>}
        {quePuede.envio !== 'nada' && <Boton variante="secundario" onClick={() => abrir('envio')}>{quePuede.envio === 'todo' ? 'Editar envío' : 'Completar guía'}</Boton>}
        {quePuede.cancelar && <Boton variante="peligro" disabled={enviando} onClick={() => abrir('cancelar')}>Cancelar pedido</Boton>}
        {quePuede.devolver && <Boton variante="peligro" onClick={() => abrir('devolver')}>Registrar devolución</Boton>}
      </div>

      {panel === 'cancelar' && (
        <PanelMotivo
          titulo="Cancelación"
          etiqueta="Motivo de la cancelación"
          confirmar="Confirmar cancelación"
          volver="No cancelar"
          aviso={vista.cobrado > 0 ? `Este pedido ya tiene ${formatCOP(vista.cobrado)} cobrados. Cancelar no los devuelve: quedan por reembolsar.` : undefined}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(m) => void cambiarEstado('cancelado', m, 'cancelar')}
        />
      )}
      {panel === 'devolver' && (
        <PanelMotivo
          titulo="Devolución"
          etiqueta="Motivo de la devolución"
          confirmar="Confirmar devolución"
          volver="No devolver"
          aviso="La mercancía vuelve al inventario. El dinero no se devuelve solo: queda por reembolsar."
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(m) => void cambiarEstado('devuelto', m, 'devolver')}
        />
      )}
      {panel === 'cobro' && quePuede.cobrar && (
        <PanelCobro
          vista={vista}
          previo={cobrosSinConfirmar(db).get(id)?.datos}
          yaLlego={yaLlego}
          alConfirmar={() => cerrarCobro(COBRO_REGISTRADO)}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(datos) => void cobrar(datos, { origen: 'cobro' })}
        />
      )}
      {panel === 'cobrarYFinalizar' && quePuede.finalizar && (
        <PanelCobro
          finaliza={{ falta: faltaParaFinalizar(vista) }}
          vista={vista}
          previo={cobrosSinConfirmar(db).get(id)?.datos}
          yaLlego={yaLlego}
          alConfirmar={() => {
            cerrarCobro(COBRO_REGISTRADO)
            void finalizarTrasCobro()
          }}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(datos) => void cobrarYFinalizar(datos)}
        />
      )}
      {panel === 'finalizar' && quePuede.finalizar && (
        <PanelFinalizar
          falta={faltaParaFinalizar(vista)}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alConfirmar={() => void finalizar('Pedido finalizado.', { origen: 'finalizar' })}
        />
      )}
      {panel === 'envio' && quePuede.envio !== 'nada' && (
        <PanelEnvio
          vista={vista}
          alcance={quePuede.envio}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(datos) => void enviar({ tipo: 'pedido_venta.editar_envio', datos }, (actual, r) => pedidoTrasEnvio(actual, r), 'Envío guardado.', { origen: 'envio' })}
        />
      )}
      {panel === 'items' && quePuede.editarItems && (
        <PanelItems
          vista={vista}
          articulos={articulos}
          nombreArticulo={nombreArticulo}
          enviando={enviando}
          avisoError={errorEnPanel}
          alCerrar={() => setPanel(null)}
          alEnviar={(lineas) =>
            void enviar(
              { tipo: 'pedido_venta.editar_items', datos: armarEdicionItems(id, lineas) },
              (actual, r) => pedidoTrasItems(actual, lineas, r),
              'Ítems guardados. El servidor recalculó los precios y el total.',
              { origen: 'items' },
            )
          }
        />
      )}

      <Tarjeta className="flex flex-col gap-2">
        <h2 className="text-seccion">Ítems</h2>
        <ul className="flex flex-col gap-2">
          {vista.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{`${formatCantidad(i.cantidad)} × ${nombreArticulo(i.articuloId)}`}</span>
              {i.subtotal !== null ? <Dinero valor={i.subtotal} /> : <span className="text-texto-secundario">—</span>}
            </li>
          ))}
        </ul>
        {(vista.descuentoValor > 0 || vista.envioCobrado > 0 || vista.impuestos > 0) && (
          <dl className="flex flex-col gap-1 border-t border-borde pt-2 text-pequeno text-texto-secundario">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatCOP(vista.subtotal)}</dd></div>
            {vista.descuentoValor > 0 && <div className="flex justify-between"><dt>Descuento</dt><dd>{`− ${formatCOP(vista.descuentoValor)}`}</dd></div>}
            {vista.impuestos > 0 && <div className="flex justify-between"><dt>Impuestos</dt><dd>{formatCOP(vista.impuestos)}</dd></div>}
            {vista.envioCobrado > 0 && <div className="flex justify-between"><dt>Envío cobrado</dt><dd>{formatCOP(vista.envioCobrado)}</dd></div>}
          </dl>
        )}
      </Tarjeta>

      <Tarjeta className="flex flex-col gap-1">
        <h2 className="text-seccion">Envío</h2>
        <p>{ENTREGAS[vista.entregaTipo] ?? 'Sin tipo de entrega'}</p>
        {vista.transportadora && <p>{`Transportadora: ${vista.transportadora}`}</p>}
        {vista.guia && <p>{`Guía: ${vista.guia}`}</p>}
        {vista.envioCosto > 0 && <p className="text-pequeno text-texto-secundario">{`Costo del envío: ${formatCOP(vista.envioCosto)}`}</p>}
        {(vista.direccion || vista.municipio) && <p className="text-pequeno text-texto-secundario">{[vista.direccion, vista.municipio].filter(Boolean).join(', ')}</p>}
      </Tarjeta>

      <Tarjeta className="flex flex-col gap-2">
        <h2 className="text-seccion">Cobros</h2>
        {vista.cobros.length === 0 ? (
          <p className="text-texto-secundario">Todavía no hay cobros.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {vista.cobros.map((c) => (
              <li key={c.id} className="flex justify-between gap-3">
                <span>{`${c.direccion === 'reembolso' ? 'Reembolso' : 'Cobro'} · ${MEDIOS[c.medio] ?? c.medio} · ${fechaLegible(c.fecha)}`}</span>
                <span>{`${c.direccion === 'reembolso' ? '− ' : ''}${formatCOP(c.valor)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>

      <Tarjeta className="flex flex-col gap-2">
        <h2 className="text-seccion">Historial</h2>
        {historial.fase === 'cargando' && <p role="status" className="text-texto-secundario">Cargando…</p>}
        {historial.fase === 'error' && <p className="text-texto-secundario">El historial necesita conexión. Los demás datos están en este teléfono.</p>}
        {historial.fase === 'listo' && historial.eventos.length === 0 && <p className="text-texto-secundario">Sin cambios de estado todavía.</p>}
        {historial.fase === 'listo' && historial.eventos.length > 0 && (
          <ul className="flex flex-col gap-1">
            {historial.eventos.map((e) => (
              <li key={e.id} className="flex flex-col">
                <span>{textoEvento(e)}</span>
                <span className="text-pequeno text-texto-secundario">{fechaLegible(e.creado_en)}</span>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </Pagina>
  )
}

function PanelMotivo({ titulo, etiqueta, confirmar, volver, aviso, enviando, avisoError, alCerrar, alEnviar }: {
  titulo: string
  etiqueta: string
  confirmar: string
  volver: string
  aviso?: string
  enviando: boolean
  avisoError: React.ReactNode
  alCerrar: () => void
  alEnviar: (motivo: string) => void
}) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | undefined>()
  function enviar(e: FormEvent) {
    e.preventDefault()
    const err = validarMotivoPedido(motivo)
    setError(err)
    if (!err) alEnviar(motivo)
  }
  return (
    <form aria-label={titulo} onSubmit={enviar} noValidate className="flex flex-col gap-4">
      {aviso && <Aviso tono="advertencia">{aviso}</Aviso>}
      <CampoTexto etiqueta={etiqueta} autoComplete="off" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} error={error} />
      {avisoError}
      <Boton type="submit" variante="peligro" disabled={enviando}>{enviando ? 'Guardando…' : confirmar}</Boton>
      <Boton variante="secundario" onClick={alCerrar}>{volver}</Boton>
    </form>
  )
}

function PanelEnvio({ vista, alcance, enviando, avisoError, alCerrar, alEnviar }: {
  vista: VistaPedido
  alcance: 'todo' | 'guia'
  enviando: boolean
  avisoError: React.ReactNode
  alCerrar: () => void
  alEnviar: (datos: NonNullable<ReturnType<typeof armarEdicionEnvio>>) => void
}) {
  // El diff se arma contra el pedido tal como estaba al abrir el panel: un pull con el panel abierto no debe borrar lo del otro socio.
  const [base] = useState(vista)
  const [f, setF] = useState<FormEnvio>(() => formEnvioDe(vista))
  const [errores, setErrores] = useState<ReturnType<typeof validarEnvio>>({})
  const [sinCambios, setSinCambios] = useState(false)
  const poner = (parcial: Partial<FormEnvio>) => setF((x) => ({ ...x, ...parcial }))
  function guardar(e: FormEvent) {
    e.preventDefault()
    const errs = alcance === 'todo' ? validarEnvio(f) : {}
    setErrores(errs)
    if (Object.keys(errs).length > 0) return
    const datos = armarEdicionEnvio(base, f, alcance)
    setSinCambios(datos === null)
    if (datos) alEnviar(datos)
  }
  return (
    <form aria-label="Envío" onSubmit={guardar} noValidate className="flex flex-col gap-4">
      {alcance === 'todo' && (
        <CampoSelect etiqueta="Tipo de entrega" value={f.entregaTipo} onChange={(ev) => poner({ entregaTipo: ev.target.value })}>
          {Object.entries(ENTREGAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </CampoSelect>
      )}
      <CampoTexto etiqueta="Transportadora" autoComplete="off" value={f.transportadora} onChange={(ev) => poner({ transportadora: ev.target.value })} />
      <CampoTexto etiqueta="Número de guía" autoComplete="off" value={f.guia} onChange={(ev) => poner({ guia: ev.target.value })} />
      {alcance === 'todo' && (
        <>
          <CampoTexto etiqueta="Costo del envío (lo que paga Camino)" inputMode="numeric" autoComplete="off" value={f.envioCosto} onChange={(ev) => poner({ envioCosto: ev.target.value })} error={errores.envioCosto} />
          <CampoTexto etiqueta="Envío cobrado al cliente" inputMode="numeric" autoComplete="off" value={f.envioCobrado} onChange={(ev) => poner({ envioCobrado: ev.target.value })} error={errores.envioCobrado} />
        </>
      )}
      {sinCambios && <Aviso tono="info">No hay cambios que guardar.</Aviso>}
      {avisoError}
      <Boton type="submit" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar envío'}</Boton>
      <Boton variante="secundario" onClick={alCerrar}>Cerrar</Boton>
    </form>
  )
}

function PanelItems({ vista, articulos, nombreArticulo, enviando, avisoError, alCerrar, alEnviar }: {
  vista: VistaPedido
  articulos: Fila[]
  nombreArticulo: (id: string) => string
  enviando: boolean
  avisoError: React.ReactNode
  alCerrar: () => void
  alEnviar: (lineas: LineaEdicion[]) => void
}) {
  const [lineas, setLineas] = useState<LineaEdicion[]>(() => lineasEdicionDe(vista))
  const [errores, setErrores] = useState<ReturnType<typeof validarLineasEdicion>>({})
  const ponerLinea = (i: number, parcial: Partial<LineaEdicion>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...parcial } : l)))
  const disponibles = articulos.filter((a) => a['activo'] !== false && !lineas.some((l) => l.articuloId === a.id))
  function guardar(e: FormEvent) {
    e.preventDefault()
    const errs = validarLineasEdicion(lineas)
    setErrores(errs)
    if (Object.keys(errs).length === 0) alEnviar(lineas)
  }
  return (
    <form aria-label="Ítems" onSubmit={guardar} noValidate className="flex flex-col gap-4">
      <Aviso tono="info">El servidor recalcula los precios y el total al guardar. Si cambias el artículo o la cantidad, usa el precio vigente.</Aviso>
      {lineas.map((l, i) => (
        <Tarjeta key={l.id ?? l.articuloId} className="flex flex-col gap-3">
          <p className="font-semibold">{nombreArticulo(l.articuloId)}</p>
          <CampoTexto etiqueta={`Cantidad de ${nombreArticulo(l.articuloId)}`} inputMode="decimal" autoComplete="off" value={l.cantidad} onChange={(ev) => ponerLinea(i, { cantidad: ev.target.value })} error={errores.lineas?.[i]?.cantidad} />
          <CampoTexto etiqueta={`Descuento % de ${nombreArticulo(l.articuloId)}`} inputMode="decimal" autoComplete="off" value={l.descuentoPct} onChange={(ev) => ponerLinea(i, { descuentoPct: ev.target.value })} error={errores.lineas?.[i]?.descuento} />
          <Boton variante="secundario" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>{`Quitar ${nombreArticulo(l.articuloId)}`}</Boton>
        </Tarjeta>
      ))}
      {errores.items && <Aviso tono="error">{errores.items}</Aviso>}
      <CampoSelect etiqueta="Agregar artículo" value="" onChange={(ev) => ev.target.value && setLineas((ls) => [...ls, { articuloId: ev.target.value, cantidad: '1', descuentoPct: '' }])}>
        <option value="">Elige un artículo…</option>
        {disponibles.map((a) => <option key={a.id} value={a.id}>{texto(a, 'nombre')}</option>)}
      </CampoSelect>
      {avisoError}
      <Boton type="submit" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar ítems'}</Boton>
      <Boton variante="secundario" onClick={alCerrar}>Cerrar</Boton>
    </form>
  )
}

/** RNF-UX-03: finalizar es irreversible y se confirma aparte. */
function PanelFinalizar({ falta, enviando, avisoError, alCerrar, alConfirmar }: {
  falta?: string
  enviando: boolean
  avisoError: React.ReactNode
  alCerrar: () => void
  alConfirmar: () => void
}) {
  return (
    <form
      aria-label="Finalizar"
      onSubmit={(e) => {
        e.preventDefault()
        alConfirmar()
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      <Aviso tono="advertencia">{falta ?? AVISO_FINALIZAR}</Aviso>
      {avisoError}
      <Boton type="submit" disabled={enviando || !!falta}>{enviando ? 'Guardando…' : 'Confirmar finalización'}</Boton>
      <Boton variante="secundario" onClick={alCerrar}>No finalizar</Boton>
    </form>
  )
}

function PanelCobro({ finaliza, vista, previo, yaLlego, alConfirmar, enviando, avisoError, alCerrar, alEnviar }: {
  /** Presente si al guardar también se finaliza (T-M4-05b): exige el saldo completo. */
  finaliza?: { falta?: string }
  vista: VistaPedido
  previo?: DatosCobro
  yaLlego: (pagoId: string) => boolean
  alConfirmar: () => void
  enviando: boolean
  avisoError: React.ReactNode
  alCerrar: () => void
  alEnviar: (datos: DatosCobro) => void
}) {
  // Id del pago fijo hasta que haya respuesta: un reintento manda el mismo pago, aunque se cierre el panel.
  const [pagoId] = useState(() => previo?.id ?? uuidV7())
  const [f, setF] = useState<FormCobro>(() =>
    previo
      ? { valor: new Intl.NumberFormat('es-CO').format(previo.valor), medio: previo.medio, fecha: previo.fecha, referencia: previo.referencia ?? '' }
      : formCobroDe(vista, hoyBogota()),
  )
  const [errores, setErrores] = useState<ReturnType<typeof validarCobro>>({})
  const poner = (parcial: Partial<FormCobro>) => setF((x) => ({ ...x, ...parcial }))
  function guardar(e: FormEvent) {
    e.preventDefault()
    // Antes de validar: si el pull ya trajo este pago, el saldo local ya lo descontó.
    if (yaLlego(pagoId)) return alConfirmar()
    const errs = validarCobro(f, vista, hoyBogota(), !!finaliza)
    setErrores(errs)
    if (Object.keys(errs).length === 0) alEnviar(armarCobro(vista.id, f, pagoId))
  }
  return (
    <form aria-label="Cobro" onSubmit={guardar} noValidate className="flex flex-col gap-4">
      {finaliza && <Aviso tono="advertencia">{finaliza.falta ?? AVISO_FINALIZAR}</Aviso>}
      <CampoTexto
        etiqueta="Valor del cobro"
        inputMode="numeric"
        autoComplete="off"
        ayuda={`Saldo por cobrar: ${formatCOP(vista.saldo)}. ${finaliza ? 'Para finalizar se cobra completo.' : 'Puedes cobrar una parte y completar después.'}`}
        value={f.valor}
        onChange={(ev) => poner({ valor: ev.target.value })}
        error={errores.valor}
      />
      <Chips
        etiqueta="Medio de pago"
        opciones={MEDIOS_COBRO.map((m) => m.texto)}
        valor={MEDIOS_COBRO.find((m) => m.valor === f.medio)?.texto ?? ''}
        alCambiar={(t) => poner({ medio: MEDIOS_COBRO.find((m) => m.texto === t)?.valor ?? 'efectivo' })}
        error={errores.medio}
      />
      <CampoTexto etiqueta="Fecha del cobro" type="date" max={hoyBogota()} value={f.fecha} onChange={(ev) => poner({ fecha: ev.target.value })} error={errores.fecha} />
      <CampoTexto etiqueta="Referencia (opcional)" autoComplete="off" value={f.referencia} onChange={(ev) => poner({ referencia: ev.target.value })} />
      {avisoError}
      <Boton type="submit" disabled={enviando || !!finaliza?.falta}>{enviando ? 'Guardando…' : finaliza ? 'Cobrar y finalizar' : 'Guardar cobro'}</Boton>
      <Boton variante="secundario" onClick={alCerrar}>Cerrar</Boton>
    </form>
  )
}
