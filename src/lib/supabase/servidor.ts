import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { configSupabase } from "@/lib/entorno";

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * Usa la clave publicable y la sesión del usuario: RLS decide qué ve.
 * La service role NO se usa aquí.
 */
export async function crearClienteServidor() {
  const config = configSupabase();
  if (!config) throw new Error("Supabase no está configurado.");

  const almacen = await cookies();

  return createServerClient(config.url, config.clavePublicable, {
    cookies: {
      getAll() {
        return almacen.getAll();
      },
      setAll(lista) {
        try {
          for (const { name, value, options } of lista) {
            almacen.set(name, value, options);
          }
        } catch {
          // En un Server Component no se pueden escribir cookies. No pasa nada:
          // el proxy refresca la sesión en cada petición.
        }
      },
    },
  });
}
