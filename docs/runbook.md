# Runbook de Camino

Guía operativa mínima para quien mantiene el proyecto. Es un esqueleto: se completa a medida que avanzan los hitos. Cierra la base de RNF-SEC-07.

## 1. Variables de entorno

La app web las lee de `apps/web/.env.local` (ignorado por Git) a partir de `.env.example`.

| Variable | Qué es | ¿Pública? |
|---|---|---|
| `VITE_SUPABASE_URL` | URL del proyecto Supabase (en local: `http://127.0.0.1:54321`) | Sí, va en el cliente |
| `VITE_SUPABASE_ANON_KEY` | Clave `anon` de Supabase | Sí, es pública por diseño; la protege RLS |

Reglas:

- Todo lo que empieza por `VITE_` termina dentro del bundle del navegador. Nunca pongas ahí nada secreto.
- **La `service_role` nunca** va en el cliente, en el repo, en `.env.example`, en logs ni en capturas. Si se filtra, se rota desde el panel de Supabase.
- Los secretos de CI (cadena de conexión para backups, `AGE_RECIPIENT`, etc.) viven solo en los *secrets* de GitHub Actions.
- Si agregas una variable nueva, documéntala aquí y en `.env.example` (sin valor real).

## 2. Cómo correr en local

Requisitos: Docker Desktop (la app web corre en un contenedor con Node 22; no se instala Node 22 en el PC) y Node 20 o superior en el PC para `setup`, `test:db`, `db:catalogo`, `db:socios` y la CLI de Supabase.

```bash
npm run setup      # una vez: dependencias del PC y de apps/web (dentro del contenedor)
npm run test:db     # pruebas del esquema en Postgres real (PGlite)
npm run dev         # app web en http://localhost:5173
npm test            # pruebas de la app (también typecheck, lint y build)
npm run db:start    # Supabase local (ver README)
cp supabase/socios.example.json supabase/socios.local.json   # una vez; edítalo con los socios reales (no repitas el cp: lo sobrescribe)
npm run db:reiniciar  # BORRA TODO lo local y lo recrea: migraciones + socios + catálogo (valida el archivo antes de borrar)
npm run db:socios     # solo crea los socios que falten; no borra nada
```

Los socios de desarrollo viven en `supabase/socios.local.json` (ignorado por Git; plantilla `socios.example.json`). Nunca van al repo ni a una base que no sea local.

- Si cambian `apps/web/package.json` o su lockfile, repetir `npm run setup`.
- El disco virtual de Docker debe estar en D: (Docker Desktop → Settings → Resources → Advanced).

## 3. Pérdida de un dispositivo

Aplica si un teléfono o computador con la app instalada se pierde, lo roban o lo usa alguien más.

1. **Cerrar todas las sesiones:** panel de Supabase, *Authentication > Users*, buscar al usuario y cerrar sesión en todos los dispositivos (o revocar sus sesiones). Eso invalida los *refresh tokens*.
2. **Cambiar la contraseña** del usuario afectado (y la del correo asociado si el dispositivo estaba abierto en él).
3. Si hay sospecha de uso indebido, revisar en el panel los últimos movimientos y pagos registrados por ese usuario.
4. Si el usuario deja de ser socio, quitarlo de la tabla `miembros`: sin membresía, RLS le devuelve 0 filas aunque conserve un token.

Qué datos pueden quedar en el dispositivo:

- Una **caché local** de lectura (catálogo, terceros, stock, pedidos recientes) en IndexedDB. Contiene datos de clientes (nombre, teléfono, municipio).
- La **cola de pendientes**: operaciones registradas sin conexión que aún no se subieron (RF-SYN-03). Estas **se pierden** si el dispositivo no se recupera.

Mitigación:

- Los pendientes nunca se suben solos, pero se avisa su antigüedad: subirlos pronto reduce la ventana de pérdida (RF-SYN-03, RF-OPS-02).
- Los pendientes se pueden exportar a JSON como respaldo de emergencia (RF-SYN-10).
- Tras cerrar sesiones el dispositivo ya no puede leer ni escribir en el servidor. La caché local sigue en el aparato: por eso conviene bloquear la pantalla del dispositivo y, si es posible, borrar el dispositivo de forma remota (Buscar mi dispositivo / Google Encuentra mi dispositivo).
- Al reponer el dato perdido, se vuelve a registrar a mano (las ops no son editables ni importables en el MVP).

## 4. Backups y restauración

Diseño en `docs/spec/PLAN.md` §12 (backup diario con `pg_dump` cifrado con `age`, retención 30 días, `restore-check.sh`).

- Workflow `backup.yml` y dónde se guardan los dumps: TODO(T-M8-01)
- Restaurar un dump en un Postgres local y correr las consultas de humo: TODO(T-M8-01)
- Respaldo de objetos de Storage (`soportes`): TODO(T-M8-01)
- Prueba de restauración documentada antes de salir a producción y luego trimestral: TODO(T-M8-01)

## 5. Reglas del entorno de desarrollo

- **Todo lo pesado va en el disco D:** repos, `node_modules`, caché de npm, imágenes y volúmenes de Docker, datos de Supabase local, navegadores de Playwright, dumps y descargas.
- **El disco C: está casi lleno:** no instales nada allí. Si una herramienta usa C: por defecto, redirige su caché o directorio de datos a D: antes de ejecutarla.
- Sin secretos en el repo ni en capturas de pantalla.

## 6. Despliegue a producción

Hasta tener backups y una restauración probada (CAM-75), en producción **no se cargan catálogo, configuración ni datos reales** (regla 14).

Las contraseñas y tokens se guardan en el gestor de contraseñas del socio y en los *secrets* de GitHub. No van al repo, a un chat ni a una captura.

### 6.1 Supabase (una sola vez)

1. En supabase.com crear un proyecto en el plan gratuito. Región: la más cercana a Colombia (*East US*). Postgres **17** (`supabase/config.toml`, `major_version`). Generar una contraseña de base de datos fuerte y guardarla. En «Data API», dejar la API activada y **sin** conceder acceso automático a las tablas nuevas si el formulario lo pregunta (las migraciones conceden lo necesario).
2. *Authentication > Sign In / Providers*: **desactivar «Allow new users to sign up»** y dejar activo solo *Email*. La configuración de `config.toml` es local y no se aplica al proyecto remoto.
3. En *Account > Access Tokens* crear un token para el despliegue.
4. En GitHub, *Settings > Secrets and variables > Actions*:
   - *Secrets*: `SUPABASE_ACCESS_TOKEN` (el token) y `SUPABASE_DB_PASSWORD`.
   - *Variables*: `SUPABASE_PROJECT_REF` (el identificador de 20 letras de la URL del proyecto).

### 6.2 Migraciones

GitHub, *Actions > DB push (producción) > Run workflow*, rama `main`, marcando la casilla del backup. El primer envío va a una base vacía y no necesita backup (D-031). Después, sin backup reciente no se corre. El paso «Migraciones que se van a aplicar» deja la lista en el registro, pero **no es una aprobación**: se aplican justo después, sin pausa, y no hay marcha atrás. Las migraciones se revisan antes, en el PR a `main`.

**Orden en cada release:** Cloudflare publica el front en cuanto se fusiona en `main`; la base no cambia hasta correr este workflow. Fusionar, esperar el CI de `main`, lanzar el `db push` de inmediato y comprobar la app. Cada migración tiene que seguir sirviendo al front anterior (los teléfonos se actualizan cuando el usuario acepta), y el front nuevo no debe romperse en los minutos en que la base aún es la anterior.

Antes de aplicar `0021` en una base que ya tenga pedidos, correr la consulta previa de `PLAN.md` §4.3.

### 6.3 Usuarios

1. En *Authentication > Sign In / Providers > Email*, subir el mínimo de contraseña a 12 caracteres: la app queda en internet.
2. *Authentication > Users > Add user*: un usuario por socio, con *Auto Confirm User* y una contraseña generada en el gestor de contraseñas.
3. En el *SQL Editor*, una vez por socio:

```sql
insert into miembros (user_id, nombre)
select id, 'NOMBRE DEL SOCIO' from auth.users where email = 'CORREO DEL SOCIO'
on conflict (user_id) do nothing;
```

4. Comprobar que `select nombre from miembros;` devuelve los dos.

`npm run db:socios` es solo para la base local y no se usa aquí.

### 6.4 Cloudflare Pages (una sola vez)

1. En el panel de Cloudflare, *Workers & Pages > Create > Pages > Connect to Git*, y elegir el repositorio. (El panel ofrece primero Workers; el proyecto usa Pages, D-033.)
2. Rama de producción: `main`.
3. *Root directory*: `apps/web`. *Build command*: `npm run build`. *Build output directory*: `dist`.
4. Variables de entorno (*Production*):

| Variable | Valor |
|---|---|
| `VITE_SUPABASE_URL` | *Project URL* de Supabase |
| `VITE_SUPABASE_ANON_KEY` | clave pública: `anon` o `sb_publishable_…`. **Nunca** `service_role` ni `sb_secret_…` |
| `NODE_VERSION` | `22` |

Sin esas variables la app compila pero no abre. Al cambiarlas hay que volver a desplegar. Las vistas previas de otras ramas no deben apuntar a producción: dejar sus variables vacías.

No hace falta `_redirects`: Pages sirve `index.html` en las rutas de la app mientras no exista un `404.html`.

### 6.5 Comprobación

- Abrir la URL `https://….pages.dev` en el teléfono e iniciar sesión.
- Abrir directamente `https://….pages.dev/inventario`: carga la app, no un 404.
- Instalar la PWA (`/instalar`) y abrirla sin conexión.
- Comprobar que nadie puede registrarse (6.1, paso 2). En PowerShell, con la URL del proyecto y la clave pública:

```powershell
$url = 'https://PROYECTO.supabase.co'
$clave = 'CLAVE_PUBLICA'
Invoke-RestMethod -Method Post -Uri "$url/auth/v1/signup" -Headers @{ apikey = $clave } -ContentType 'application/json' -Body '{"email":"prueba-registro@example.com","password":"Una-clave-de-prueba-123"}'
```

  Tiene que **fallar** diciendo que el registro está desactivado (`signup_disabled`). Si en cambio devuelve un usuario, borrarlo en *Authentication > Users* y corregir 6.1.

El plan gratuito de Supabase pausa un proyecto tras cerca de una semana sin actividad. Hasta que exista el *keep-alive* (CAM-76), si la app no responde hay que reactivarlo desde el panel.
