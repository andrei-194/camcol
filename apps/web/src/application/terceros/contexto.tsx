import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { obtenerClienteSupabase } from '../../infra/supabase/client'
import { useSync } from '../sync/SyncProvider'
import { crearTercerosApi, type TercerosApi } from './tercerosApi'

interface ContextoTerceros {
  api: TercerosApi
  /** Pull de lectura tras una escritura, para que el teléfono quede al día. */
  refrescar(): Promise<void>
}

const Contexto = createContext<ContextoTerceros | null>(null)
let apiReal: TercerosApi | undefined // cliente real, creado al primer uso

/** Entrega la API de escrituras de terceros y el refresco (en pruebas, con falsos). Opcional en la app real. */
export function TercerosApiProvider({ children, ...valor }: ContextoTerceros & { children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

/** Sin proveedor usa el cliente real de Supabase (perezoso) y el pull de `SyncProvider`. */
export function useTercerosApi(): ContextoTerceros {
  const ctx = useContext(Contexto)
  const sync = useSync()
  return useMemo(() => {
    if (ctx) return ctx
    const api: TercerosApi = new Proxy({} as TercerosApi, {
      get: (_, metodo: keyof TercerosApi) => {
        apiReal ??= crearTercerosApi(obtenerClienteSupabase())
        return apiReal[metodo]
      },
    })
    return { api, refrescar: async () => void (await sync?.actualizar()) }
  }, [ctx, sync])
}
