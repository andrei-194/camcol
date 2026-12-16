// Comprobaciones del despliegue a producción (T-M8-08, CAM-82). No toca la base: lee los archivos del repo.
// Ejecutar: npm run test:db
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const raiz = new URL('../../', import.meta.url);
const ruta = new URL('.github/workflows/db-push.yml', raiz);

assert.ok(existsSync(ruta), '[RNF-SEC-03] existe .github/workflows/db-push.yml');
// Sin comentarios, para no dar por cumplido algo que solo está escrito en un comentario.
const yml = readFileSync(ruta, 'utf8').replace(/\r/g, '').replace(/^\s*#.*$/gm, '');

const disparadores = yml.match(/^on:\n((?:[ \t]+.*\n|\n)+)/m)?.[1] ?? '';
assert.match(disparadores, /^ {2}workflow_dispatch:/m, '[T-M8-08] db-push es manual');
assert.doesNotMatch(disparadores, /^ {2}(push|pull_request|schedule|workflow_run):/m, '[T-M8-08] ningún disparador automático');
assert.match(yml, /if: github\.ref == 'refs\/heads\/main'/, '[T-M8-08] solo desde main');
for (const trabajo of ['base-de-datos', 'app-web']) {
  assert.ok(yml.includes(trabajo), `[T-M8-08] exige el trabajo ${trabajo} del CI en verde`);
}
assert.match(yml, /inputs\.backup/, '[T-M8-08] pide confirmar el backup reciente');
assert.ok(yml.indexOf('--dry-run') > -1 && yml.indexOf('--dry-run') < yml.lastIndexOf('db push'), '[T-M8-08] muestra las migraciones antes de aplicarlas');
// Desde la CLI 3, `db push` sin --remote apunta a la base local.
for (const linea of yml.match(/.*supabase db push.*/g) ?? []) {
  assert.match(linea, /--remote/, '[T-M8-08] cada db push apunta al proyecto enlazado');
}
assert.match(yml, /npm ci/,'[T-M8-08] usa la CLI de Supabase fijada en el lockfile');
for (const secreto of ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD']) {
  assert.match(yml, new RegExp(`${secreto}: \\$\\{\\{ secrets\\.${secreto} \\}\\}`), `[RNF-SEC-03] ${secreto} sale de los secrets`);
}
assert.doesNotMatch(yml, /service_role|sbp_[A-Za-z0-9]|sb_secret_/i, '[RNF-SEC-03] sin claves en el archivo');
assert.doesNotMatch(yml, /--include-seed|db reset/, '[regla 14] nunca siembra ni reinicia la base remota');

// Cloudflare Pages sirve index.html en cualquier ruta solo si la salida no tiene un 404.html.
assert.ok(!existsSync(new URL('apps/web/public/404.html', raiz)), '[T-M8-08] sin 404.html: las rutas directas de la PWA abren');

console.log('OK despliegue');
