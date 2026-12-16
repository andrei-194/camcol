import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ETIQUETA_ESTADO_VENTA, FILTROS_VACIOS, contarVistas, filaVenta, filtrarPedidos, rangoInvertido, usePedidos, type FiltrosVentas } from '../../application/ventas/lista'
import { useTerceros } from '../../application/terceros/terceros'
import type { Fila } from '../../infra/db/db'
import { Aviso } from '../componentes/Aviso'
import { Boton, BotonEnlace } from '../componentes/Boton'
import { CampoTexto } from '../componentes/CampoTexto'
import { Dinero } from '../componentes/Dinero'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { FilaLista } from '../componentes/FilaLista'
import { Pagina } from '../componentes/Pagina'
import { Segmentos } from '../componentes/Segmentos'
import { CampoSelect } from '../catalogo/campos'
import { fechaLegible } from '../compras/Compras'
import { usePendientesCtx } from '../pendientes/contexto'

const SIN_FILAS: Fila[] = [] // referencia estable mientras no hay datos: no invalida los useMemo

const ORIGENES: Record<string, string> = { whatsapp: 'WhatsApp', web: 'Web', manual: 'Manual' }

/**
 * Pedidos de venta (RF-VEN-06, D-024). Lee Dexie: funciona sin conexión y el pedido recién creado aparece solo.
 * «Por confirmar» y «Esperando pago» son atajos del filtro de estado.
 */
export function Ventas() {
  const { db } = usePendientesCtx()
  const carga = usePedidos(db)
  const terceros = useTerceros(db)
  const [f, setF] = useState<FiltrosVentas>(FILTROS_VACIOS)
  const poner = <K extends keyof FiltrosVentas>(k: K, v: FiltrosVentas[K]) => setF((x) => ({ ...x, [k]: v }))
  const clientes = terceros.fase === 'listo' ? terceros.terceros : SIN_FILAS
  // Todos los clientes, borrados incluidos: sus pedidos conservan el nombre. `null` mientras no se leen.
  // Si no se pudieron leer, el mapa va vacío (no se queda «…» para siempre) y la pantalla lo avisa.
  const nombres = useMemo(() => (terceros.fase === 'listo' ? new Map(terceros.terceros.map((t) => [t.id, String(t['nombre'] ?? '')])) : terceros.fase === 'error' ? new Map<string, string>() : null), [terceros])
  const pedidos = carga.fase === 'listo' ? carga.pedidos : SIN_FILAS
  // La búsqueda por cliente espera a que los clientes estén leídos: sin ellos no hay «Sin resultados» falso.
  const filtros = useMemo(() => (terceros.fase === 'listo' ? f : { ...f, texto: '' }), [terceros.fase, f])
  const visibles = useMemo(() => filtrarPedidos(pedidos, clientes, filtros), [pedidos, clientes, filtros])
  const invertido = rangoInvertido(f)
  const cuentas = useMemo(() => contarVistas(pedidos), [pedidos])

  return (
    <Pagina titulo="Ventas" volverA="/">
      <BotonEnlace to="/ventas/nuevo">Nuevo pedido</BotonEnlace>
      <p className="text-pequeno text-texto-secundario">Pedidos guardados en este teléfono: abiertos y finalizados recientes.</p>
      {carga.fase === 'cargando' && <p role="status">Cargando…</p>}
      {carga.fase === 'error' && <Aviso tono="error">No se pudieron leer los pedidos guardados en este teléfono.</Aviso>}
      {terceros.fase === 'error' && <Aviso tono="error">No se pudieron leer los clientes: la búsqueda por cliente no está disponible.</Aviso>}
      {carga.fase === 'listo' && (
        <>
          <Segmentos
            etiqueta="Vista de pedidos"
            opciones={[
              { valor: '', texto: `Todos ${cuentas.todos}` },
              { valor: 'recibido', texto: `Por confirmar ${cuentas.recibido}` },
              { valor: 'confirmado', texto: `Esperando pago ${cuentas.confirmado}` },
            ]}
            valor={f.estado}
            alCambiar={(v) => poner('estado', v)}
          />
          <div className="flex flex-col gap-3">
            <CampoSelect etiqueta="Estado" value={f.estado} onChange={(e) => poner('estado', e.target.value)}>
              <option value="">Todos los estados</option>
              {Object.entries(ETIQUETA_ESTADO_VENTA).map(([valor, e]) => (
                <option key={valor} value={valor}>
                  {e.texto}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect etiqueta="Origen" value={f.origen} onChange={(e) => poner('origen', e.target.value)}>
              <option value="">Todos los orígenes</option>
              {Object.entries(ORIGENES).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </CampoSelect>
            <CampoTexto etiqueta="Buscar cliente" type="search" placeholder="Nombre, teléfono o documento" autoComplete="off" value={f.texto} onChange={(e) => poner('texto', e.target.value)} />
            <div className="flex gap-2">
              <CampoTexto etiqueta="Desde" type="date" value={f.desde} onChange={(e) => poner('desde', e.target.value)} />
              <CampoTexto etiqueta="Hasta" type="date" value={f.hasta} onChange={(e) => poner('hasta', e.target.value)} />
            </div>
          </div>
          {pedidos.length === 0 && <Aviso>Aún no hay pedidos. Crea el primero con «Nuevo pedido».</Aviso>}
          {pedidos.length > 0 && visibles.length === 0 && (
            <>
              <Aviso>{invertido ? '«Desde» es posterior a «Hasta»: ningún día cumple.' : 'Sin resultados para esos filtros.'}</Aviso>
              <Boton variante="secundario" onClick={() => setF(FILTROS_VACIOS)}>
                Limpiar filtros
              </Boton>
            </>
          )}
          {visibles.length > 0 && (
            <ul aria-label="Pedidos" className="rounded-tarjeta bg-superficie px-4">
              {visibles.map((p) => {
                const v = filaVenta(p, nombres)
                const estado = ETIQUETA_ESTADO_VENTA[v.estado] ?? { texto: v.estado || 'Sin estado', tono: 'neutro' as const }
                return (
                  <FilaLista key={v.id} className="py-2">
                    <Link to={`/ventas/${v.id}`} className="flex w-full min-w-0 items-center justify-between gap-3">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span data-testid="cliente" className="truncate font-semibold">
                          {v.cliente}
                        </span>
                        <span className="flex flex-wrap items-center gap-2 text-pequeno text-texto-secundario">
                          <span>{fechaLegible(v.fecha)}</span>
                          <EtiquetaEstado tono={estado.tono}>{estado.texto}</EtiquetaEstado>
                          {v.origen && <span>{ORIGENES[v.origen] ?? v.origen}</span>}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end">
                        <Dinero valor={v.total} className="text-seccion" />
                        {v.estado === 'confirmado' && v.saldo > 0 && (
                          <span className="text-pequeno text-texto-secundario">
                            Saldo <Dinero valor={v.saldo} />
                          </span>
                        )}
                      </span>
                    </Link>
                  </FilaLista>
                )
              })}
            </ul>
          )}
        </>
      )}
    </Pagina>
  )
}
