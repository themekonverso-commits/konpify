/**
 * Base de datos de prueba: PGlite en memoria con las migraciones reales.
 * Cada prueba crea la suya, así que no hay datos compartidos ni que limpiar.
 */
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { aplicarMigraciones } from "../../scripts/db/migraciones.mts";

export async function crearBase() {
  const db = await PGlite.create();
  await aplicarMigraciones(db, { silencioso: true });
  return db;
}

export async function crearUsuario(db: PGlite, email: string): Promise<string> {
  const r = await db.query<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]);
  return r.rows[0].id;
}

/** Ejecuta fn como el usuario dado (rol authenticated + claims), igual que la app. */
export async function comoUsuario<T>(
  db: PGlite,
  usuario: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(usuario ? { sub: usuario, role: "authenticated" } : { role: "anon" }),
    ]);
    await tx.exec(usuario ? "set local role authenticated" : "set local role anon");
    return fn(tx);
  });
}

/** Espera que la promesa falle y devuelve el mensaje. */
export async function falla(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("Se esperaba un error y no lo hubo.");
}
