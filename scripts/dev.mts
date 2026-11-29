/**
 * `pnpm dev`: servidor de desarrollo de Konpify.
 *
 * - Con DATABASE_URL (Supabase), solo arranca Next.
 * - Sin ella, levanta Postgres local con PGlite (datos en .pglite/), aplica las
 *   migraciones pendientes y arranca Next apuntando a esa base.
 *
 * Los argumentos se pasan a `next dev` (ej.: `pnpm dev --port 3080`).
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { aplicarMigraciones } from "./db/migraciones.mts";

const PUERTO_DB = 54329;
const argumentos = process.argv.slice(2);
const entorno = { ...process.env };
let cerrar = async () => {};

if (!process.env.DATABASE_URL) {
  await mkdir(".pglite", { recursive: true });
  console.log("▲ Konpify · Postgres local (PGlite) en .pglite/datos");
  const db = await PGlite.create({ dataDir: ".pglite/datos" });
  await aplicarMigraciones(db, { semilla: true });
  const servidor = new PGLiteSocketServer({ db, port: PUERTO_DB, host: "127.0.0.1" });
  await servidor.start();
  console.log(`  ✓ escuchando en 127.0.0.1:${PUERTO_DB}`);
  entorno.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PUERTO_DB}/postgres`;
  entorno.KONPIFY_DB_LOCAL = "1";
  cerrar = async () => {
    await servidor.stop();
    await db.close();
  };
}

const next = spawn("node_modules/.bin/next", ["dev", ...argumentos], { stdio: "inherit", env: entorno });

async function salir(codigo: number) {
  await cerrar().catch(() => {});
  process.exit(codigo);
}

process.on("SIGINT", () => next.kill("SIGINT"));
process.on("SIGTERM", () => next.kill("SIGTERM"));
next.on("exit", (codigo) => void salir(codigo ?? 0));
