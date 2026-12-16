import { Link } from 'react-router-dom'
import { ETIQUETA_ESTADO, construirVista, ordenesOrdenadas, useOrdenes } from '../../application/compras/ordenes'
import { useTerceros } from '../../application/terceros/terceros'
import type { Fila } from '../../infra/db/db'
import { formatFecha } from '../../lib/formato'
import { Aviso } from '../componentes/Aviso'
import { BotonEnlace } from '../componentes/Boton'
import { Dinero } from '../componentes/Dinero'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { FilaLista } from '../componentes/FilaLista'
import { Pagina } from '../componentes/Pagina'
import { usePendientesCtx } from '../pendientes/contexto'

/** `17/11/2026`, o «Sin fecha» si la fila no trae una fecha válida (nunca debe tirar abajo la lista). */
export function fechaLegible(valor: unknown): string {
  try {
    return formatFecha(String(valor ?? ''))
  } catch {
    return 'Sin fecha'
  }
}

/** Compras y encargos, la más reciente primero (RF-COM-03). Lee Dexie: funciona sin conexión. */
export function Compras() {
  const { db } = usePendientesCtx()
  const carga = useOrdenes(db)
  const terceros = useTerceros(db)
  // `null` mientras no se leen los proveedores: la lista no inventa «Proveedor sin nombre».
  const nombres = terceros.fase === 'listo' ? new Map<string, string>(terceros.terceros.map((t) => [t.id, String(t['nombre'] ?? '')])) : null
  return (
    <Pagina titulo="Compras" volverA="/mas">
      <BotonEnlace to="/compras/nueva">Nueva compra</BotonEnlace>
      {carga.fase === 'cargando' && <p role="status">Cargando…</p>}
      {carga.fase === 'error' && <Aviso tono="error">No se pudieron leer las compras guardadas en este teléfono.</Aviso>}
      {carga.fase === 'listo' && <Contenido ordenes={carga.ordenes} outbox={carga.outbox} nombres={nombres} />}
    </Pagina>
  )
}

function Contenido({ ordenes, outbox, nombres }: { ordenes: Fila[]; outbox: Parameters<typeof construirVista>[1]; nombres: Map<string, string> | null }) {
  const lista = ordenesOrdenadas(ordenes)
  if (lista.length === 0) return <Aviso>Aún no hay compras. Registra la primera con «Nueva compra».</Aviso>
  return (
    <ul aria-label="Compras" className="rounded-tarjeta bg-superficie px-4">
      {lista.map((o) => {
        const v = construirVista(o, outbox)
        const estado = ETIQUETA_ESTADO[v.estado] ?? { texto: v.estado || 'Sin estado', tono: 'neutro' as const }
        const sinSubir = v.ordenSinSubir || v.opsSinSubir > 0
        return (
          <FilaLista key={o.id} className="py-2">
            <Link to={`/compras/${o.id}`} className="flex w-full min-w-0 items-center justify-between gap-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-semibold">{nombres ? nombres.get(v.proveedorId) || 'Proveedor sin nombre' : '…'}</span>
                <span className="flex flex-wrap items-center gap-2 text-pequeno text-texto-secundario">
                  {fechaLegible(v.fecha)}
                  <EtiquetaEstado tono={estado.tono}>{estado.texto}</EtiquetaEstado>
                  {sinSubir && <EtiquetaEstado tono="advertencia">⏳ Sin subir</EtiquetaEstado>}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <Dinero valor={v.total} className="text-seccion" />
                {v.estado !== 'cancelada' && v.modalidad !== 'apertura' && v.saldo > 0 && (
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
  )
}
