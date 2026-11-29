import "server-only";

import postgres from "postgres";

/**
 * Conexión directa a Postgres (Supabase en producción, PGlite en local).
 * Toda consulta del panel pasa por `comoUsuario()` (src/lib/db/sesion.ts),
 * que baja al rol `authenticated` para que RLS se aplique.
 */
const globalConDb = globalThis as unknown as { __konpifySql?: postgres.Sql };

export function sql(): postgres.Sql {
  if (globalConDb.__konpifySql) return globalConDb.__konpifySql;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL no está definida. En local arranca con `pnpm dev` (levanta Postgres con PGlite); en producción, la cadena de conexión de Supabase.",
    );
  }

  const local = process.env.KONPIFY_DB_LOCAL === "1";
  globalConDb.__konpifySql = postgres(url, {
    // PGlite es una sola conexión: con más, dos transacciones se mezclarían.
    max: local ? 1 : 5,
    // El pooler de Supabase en modo transacción no admite sentencias preparadas.
    prepare: false,
    idle_timeout: 20,
    onnotice: () => {},
  });
  return globalConDb.__konpifySql;
}
