-- 0022 · Permiso de lectura explícito para v_por_reembolsar (CAM-82, hallazgo de egm-lite).
-- La vista (0017) se creó después del `grant ... on all tables` de 0004 y dependía de que el proyecto
-- concediera solo los privilegios a las relaciones nuevas, algo que Supabase está dejando de hacer.
-- `security_invoker`: la RLS de las tablas de base sigue mandando.
grant select on v_por_reembolsar to authenticated;
