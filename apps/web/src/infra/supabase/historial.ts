import { obtenerClienteSupabase } from './client'

export interface EventoPedido {
  id: number
  estado_anterior: string | null
  estado_nuevo: string
  motivo: string | null
  creado_en: string
}

/**
 * Historial de estados de un pedido (RF-VEN-07). `sync_pull` no trae `eventos_estado` (D-026): es una consulta puntual
 * en línea, protegida por la RLS de los socios. Sin conexión lanza; la pantalla lo avisa y el resto del detalle sigue.
 */
export async function leerHistorialPedido(pedidoId: string): Promise<EventoPedido[]> {
  const { data, error } = await obtenerClienteSupabase()
    .from('eventos_estado')
    .select('id, estado_anterior, estado_nuevo, motivo, creado_en')
    .eq('entidad', 'pedido_venta')
    .eq('entidad_id', pedidoId)
    .order('id', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as EventoPedido[]
}
