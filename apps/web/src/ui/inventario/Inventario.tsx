import type { ReactNode } from 'react'
import { useCatalogoCtx } from '../../application/catalogo/contexto'
import { useStock, type ExistenciaArticulo } from '../../application/inventario/stock'
import { formatCantidad, formatFechaHora } from '../../lib/formato'
import { Aviso } from '../componentes/Aviso'
import { Dinero } from '../componentes/Dinero'
import { EtiquetaEstado } from '../componentes/EtiquetaEstado'
import { Pagina } from '../componentes/Pagina'
import { Tarjeta } from '../componentes/Tarjeta'

/** `/inventario`: stock por artículo (RF-INV-01). Lee de Dexie: sin red muestra el último dato con su hora (RF-INV-05). */
export function Inventario() {
  const { db } = useCatalogoCtx()
  const carga = useStock(db)
  return (
    <Pagina titulo="Inventario">
      {carga.fase === 'cargando' && <p role="status">Cargando…</p>}
      {carga.fase === 'error' && <Aviso tono="error">No se pudo leer el inventario guardado en este teléfono.</Aviso>}
      {carga.fase === 'listo' && (
        <>
          {carga.ultimoPull && (
            <p className="text-pequeno text-texto-secundario">Datos al {formatFechaHora(carga.ultimoPull)}</p>
          )}
          {carga.existencias.length === 0 ? (
            <Aviso>Todavía no hay datos de inventario. Aparecen después de la primera sincronización.</Aviso>
          ) : (
            <ul aria-label="Stock por artículo" className="flex flex-col gap-3">
              {carga.existencias.map((e) => (
                <Articulo key={e.articuloId} e={e} />
              ))}
            </ul>
          )}
        </>
      )}
    </Pagina>
  )
}

function Articulo({ e }: { e: ExistenciaArticulo }) {
  return (
    <li aria-label={e.nombre}>
      <Tarjeta className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 break-words font-semibold">{e.nombre}</h2>
          {e.faltante > 0 && <EtiquetaEstado tono="peligro">Faltan {formatCantidad(e.faltante)}</EtiquetaEstado>}
          {e.inactivo && <EtiquetaEstado>Inactivo</EtiquetaEstado>}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <Cifra etiqueta="Físico">
            {formatCantidad(e.fisico)} {e.unidad}
          </Cifra>
          <Cifra etiqueta="Disponible">{formatCantidad(e.disponible)}</Cifra>
          <Cifra etiqueta="Comprometido">{formatCantidad(e.comprometido)}</Cifra>
          <Cifra etiqueta="En camino">{formatCantidad(e.enCamino)}</Cifra>
          <Cifra etiqueta="Costo promedio">{e.costoPromedio > 0 ? <Dinero valor={e.costoPromedio} /> : '—'}</Cifra>
        </dl>
      </Tarjeta>
    </li>
  )
}

function Cifra({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-pequeno text-texto-secundario">{etiqueta}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  )
}
