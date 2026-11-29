import "server-only";

import { sql } from "./cliente";
import type { Tx } from "./sesion";

/**
 * Consulta como la API pública: rol `anon` y la tienda de la clave en los claims.
 * Las políticas `*_api` de la base de datos limitan lo visible a lo publicado
 * de esa tienda (ver supabase/migrations/20261129150000_api_publica.sql).
 */
export async function comoApi<T>(tienda: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const claims = JSON.stringify(tienda ? { role: "anon", kp_store: tienda } : { role: "anon" });
  return sql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role anon`;
    return fn(tx);
  }) as Promise<T>;
}

/**
 * Tareas internas del servidor (entrega de webhooks, eventos de Stripe): rol de
 * la conexión, sin RLS. Nunca la llames con datos que vengan de una petición sin
 * haberlos verificado antes, y nunca desde un componente de cliente.
 */
export async function comoServicio<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin(fn) as Promise<T>;
}
