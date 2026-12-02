import { Route, Routes } from 'react-router-dom'
import { Ajustes } from './ui/Ajustes'
import { ComoInstalar } from './ui/ComoInstalar'
import { Home } from './ui/Home'
import { CompraDetalle } from './ui/compras/CompraDetalle'
import { CompraNueva } from './ui/compras/CompraNueva'
import { Compras } from './ui/compras/Compras'
import { GastoNuevo } from './ui/gastos/GastoNuevo'
import { Gastos } from './ui/gastos/Gastos'
import { Mas } from './ui/Mas'
import { Proximamente } from './ui/Proximamente'
import { LoginPage } from './ui/auth/LoginPage'
import { Catalogo } from './ui/catalogo/Catalogo'
import { FormularioArticulo } from './ui/catalogo/FormularioArticulo'
import { ListasPrecio } from './ui/catalogo/ListasPrecio'
import { Pendientes } from './ui/pendientes/Pendientes'
import { PedidoNuevo } from './ui/ventas/PedidoNuevo'
import { Ventas } from './ui/ventas/Ventas'
import { TerceroDetalle } from './ui/terceros/TerceroDetalle'
import { TerceroEditar } from './ui/terceros/TerceroEditar'
import { TerceroNuevo } from './ui/terceros/TerceroNuevo'
import { Terceros } from './ui/terceros/Terceros'
import { RequireAuth } from './ui/auth/RequireAuth'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/instalar" element={<ComoInstalar />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Home />} />
        <Route path="/ajustes" element={<Ajustes />} />
        <Route path="/mas" element={<Mas />} />
        <Route path="/ventas" element={<Ventas />} />
        <Route path="/ventas/nuevo" element={<PedidoNuevo />} />
        <Route path="/ventas/:id" element={<Proximamente titulo="Pedido" volverA="/ventas" detalle="Aquí verás el detalle del pedido y sus acciones." />} />
        <Route path="/compras" element={<Compras />} />
        <Route path="/compras/nueva" element={<CompraNueva />} />
        <Route path="/compras/:id" element={<CompraDetalle />} />
        <Route path="/inventario" element={<Proximamente titulo="Inventario" detalle="Aquí verás el stock, el kardex y los lotes." />} />
        <Route path="/gastos" element={<Gastos />} />
        <Route path="/gastos/nuevo" element={<GastoNuevo />} />
        <Route path="/pendientes" element={<Pendientes />} />
        <Route path="/catalogo" element={<Catalogo />} />
        <Route path="/catalogo/listas" element={<ListasPrecio />} />
        <Route path="/catalogo/articulos/nuevo" element={<FormularioArticulo />} />
        <Route path="/catalogo/articulos/:id" element={<FormularioArticulo />} />
        <Route path="/terceros" element={<Terceros />} />
        <Route path="/terceros/nuevo" element={<TerceroNuevo />} />
        <Route path="/terceros/:id" element={<TerceroDetalle />} />
        <Route path="/terceros/:id/editar" element={<TerceroEditar />} />
      </Route>
    </Routes>
  )
}
