import "server-only";

import type postgres from "postgres";
import { usuarioActual, type UsuarioPanel } from "@/lib/auth/sesion";
import { sql } from "./cliente";

export type Tx = postgres.TransactionSql;

/**
 * Ejecuta `fn` en una transacción como el usuario de la sesión:
 * rol `authenticated` y sus claims, igual que haría Supabase con su JWT.
 * Así RLS decide qué filas se ven, también desde el servidor.
 */
export async function comoUsuario<T>(fn: (tx: Tx, usuario: UsuarioPanel) => Promise<T>): Promise<T> {
  const usuario = await usuarioActual();
  const claims = JSON.stringify({ sub: usuario.id, email: usuario.email, role: "authenticated" });

  return sql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    return fn(tx, usuario);
  }) as Promise<T>;
}

/** Traduce errores de Postgres a mensajes para el usuario, sin filtrar detalles internos. */
export function mensajeDeError(error: unknown, porDefecto = "No se pudo guardar. Inténtalo de nuevo."): string {
  if (error && typeof error === "object" && "code" in error) {
    const e = error as { code?: string; message?: string; constraint_name?: string };
    // Errores lanzados a propósito por nuestras funciones (raise exception).
    if ((e.code === "P0001" || e.code === "P0002" || e.code === "42501") && e.message && !e.message.includes("permission denied")) {
      return e.message;
    }
    if (e.code === "23505") return "Ya existe un registro con ese valor.";
    if (e.code === "23514") return "Algún dato no tiene un formato válido.";
    if (e.code === "42501") return "No tienes permiso para hacer esto.";
  }
  return porDefecto;
}
