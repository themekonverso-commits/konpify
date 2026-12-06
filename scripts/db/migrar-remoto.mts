/**
 * `pnpm db:migrar`: aplica la capa de compatibilidad y las migraciones de
 * supabase/migrations/ a un Postgres remoto (Neon en producción).
 *
 * Lee la conexión de .env.produccion.local (DATABASE_URL_UNPOOLED, conexión
 * directa) y nunca la imprime. Con --ensayo solo lista lo que aplicaría.
 * Cada migración va en su propia transacción y queda registrada en
 * _konpify.migraciones; si una falla, se detiene sin aplicar las siguientes.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

const RAIZ = new URL("../../", import.meta.url).pathname;
const ensayo = process.argv.includes("--ensayo");

async function leerEntorno(archivo: string) {
  const texto = await readFile(join(RAIZ, archivo), "utf8");
  const valores: Record<string, string> = {};
  for (const linea of texto.split("\n")) {
    const m = linea.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) valores[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return valores;
}

async function sqlDe(carpeta: string) {
  const ruta = join(RAIZ, carpeta);
  const archivos = (await readdir(ruta)).filter((f) => f.endsWith(".sql")).sort();
  return Promise.all(archivos.map(async (nombre) => ({ nombre, sql: await readFile(join(ruta, nombre), "utf8") })));
}

const entorno = await leerEntorno(".env.produccion.local");
const url = entorno.DATABASE_URL_UNPOOLED || entorno.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL_UNPOOLED en .env.produccion.local (vercel env pull .env.produccion.local --environment production).");

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

try {
  const [{ usuario }] = await sql<{ usuario: string }[]>`select current_user as usuario`;
  console.log(`▲ Konpify · migraciones en el Postgres remoto (usuario ${usuario})`);

  if (!ensayo) {
    // En un Postgres gestionado no hay superusuario: service_role se crea sin
    // BYPASSRLS (no se usa en Konpify) y el usuario de la conexión pasa a ser
    // miembro de los roles para poder hacer `set local role` como en local.
    await sql.unsafe(`
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
      end $$;`);
    for (const { sql: compat } of await sqlDe("supabase/local")) {
      if (compat.includes("SOLO LOCAL. Usuario de la vista previa")) continue;
      await sql.unsafe(compat);
    }
    await sql.unsafe(`grant anon, authenticated, service_role to "${usuario}"`);
    await sql.unsafe(`
      create schema if not exists _konpify;
      revoke all on schema _konpify from public;
      create table if not exists _konpify.migraciones (nombre text primary key, aplicada_en timestamptz not null default now());`);
  }

  const existe = await sql`select 1 from pg_tables where schemaname = '_konpify' and tablename = 'migraciones'`;
  const hechas = new Set(existe.length ? (await sql<{ nombre: string }[]>`select nombre from _konpify.migraciones`).map((r) => r.nombre) : []);

  let nuevas = 0;
  for (const { nombre, sql: migracion } of await sqlDe("supabase/migrations")) {
    if (hechas.has(nombre)) continue;
    nuevas++;
    if (ensayo) {
      console.log(`  · pendiente ${nombre}`);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(migracion);
      await tx`insert into _konpify.migraciones (nombre) values (${nombre})`;
    });
    console.log(`  ✓ ${nombre}`);
  }
  console.log(nuevas === 0 ? "  ✓ base al día" : ensayo ? `  ${nuevas} pendientes (ensayo: no se aplicó nada)` : `  ✓ ${nuevas} aplicadas`);
} finally {
  await sql.end();
}
