// Permisos de lectura explícitos (CAM-82). Ejecutar: npm run test:db
// En un proyecto Supabase que no expone solo las tablas nuevas, cada tabla y vista necesita su `grant`.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite({ extensions: { pg_trgm } });
const carpeta = new URL('../../supabase/migrations/', import.meta.url);
const migraciones = readdirSync(carpeta).filter((f) => f.endsWith('.sql')).sort();
const cargar = (f) => db.exec(readFileSync(new URL(f, carpeta), 'utf8'));

// Stub de Supabase SIN concesión automática de tablas y vistas nuevas (la opción que Supabase está dejando por defecto).
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  grant usage on schema public to anon, authenticated;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.buckets, storage.objects to anon, authenticated;

  create publication supabase_realtime;
`);
await cargar(migraciones[0]);
await db.exec(`alter publication supabase_realtime add table terceros, pedidos_venta`);
for (const f of migraciones.slice(1)) await cargar(f);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✔', name); }
  catch (e) { console.log('  ✖', name, '\n     ', e.message); process.exitCode = 1; }
};

const relaciones = await q(`
  select c.oid, c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
     and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
   order by 2`);

await test('[RNF-SEC-02] authenticated puede leer cada tabla y vista de public', async () => {
  assert.ok(relaciones.length > 20, `solo ${relaciones.length} relaciones`);
  const cerradas = [];
  for (const r of relaciones) {
    const [{ ok }] = await q(`select has_table_privilege('authenticated', $1::oid, 'select') as ok`, [r.oid]);
    if (!ok) cerradas.push(r.relname);
  }
  assert.deepEqual(cerradas, [], `sin grant: ${cerradas.join(', ')}`);
});

console.log(`\n${passed} pruebas ok`);
