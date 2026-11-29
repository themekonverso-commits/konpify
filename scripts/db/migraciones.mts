/**
 * Aplica, en orden, la capa local de compatibilidad con Supabase y las
 * migraciones de supabase/migrations/ sobre un PGlite. Lo usan `pnpm dev`
 * (base local persistente) y las pruebas (base en memoria).
 *
 * Nunca se usa contra Supabase: allí las migraciones se aplican con la CLI
 * (`supabase db push`).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";

const RAIZ = new URL("../../", import.meta.url).pathname;

async function sqlDe(carpeta: string) {
  const ruta = join(RAIZ, carpeta);
  const archivos = (await readdir(ruta)).filter((f) => f.endsWith(".sql")).sort();
  return Promise.all(
    archivos.map(async (nombre) => ({ nombre, sql: await readFile(join(ruta, nombre), "utf8") })),
  );
}

export async function aplicarMigraciones(
  db: PGlite,
  { semilla = false, silencioso = false }: { semilla?: boolean; silencioso?: boolean } = {},
) {
  const log = silencioso ? () => {} : (m: string) => console.log(m);

  for (const { sql } of await sqlDe("supabase/local")) {
    // La compatibilidad es idempotente; la semilla solo si se pide.
    if (sql.includes("SOLO LOCAL. Usuario de la vista previa") && !semilla) continue;
    await db.exec(sql);
  }

  await db.exec(`
    create schema if not exists _konpify_local;
    create table if not exists _konpify_local.migraciones (
      nombre text primary key,
      aplicada_en timestamptz not null default now()
    );
  `);

  const hechas = new Set(
    (await db.query<{ nombre: string }>("select nombre from _konpify_local.migraciones")).rows.map(
      (r) => r.nombre,
    ),
  );

  let nuevas = 0;
  for (const { nombre, sql } of await sqlDe("supabase/migrations")) {
    if (hechas.has(nombre)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query("insert into _konpify_local.migraciones (nombre) values ($1)", [nombre]);
    });
    log(`  ✓ migración ${nombre}`);
    nuevas++;
  }
  if (nuevas === 0) log("  ✓ base local al día");
}
