import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { configSupabase, vistaPreviaActiva } from "@/lib/entorno";
import { crearClienteServidor } from "@/lib/supabase/servidor";

const ID_VISTA_PREVIA = "00000000-0000-4000-8000-000000000001";

export type UsuarioPanel = {
  id: string;
  email: string;
  vistaPrevia: boolean;
};

/**
 * Capa de acceso: la comprobación real de la sesión. Úsala en cada página
 * con datos, cada Server Action y cada Route Handler del panel.
 * Devuelve solo lo que necesita la interfaz (nada del token).
 *
 * Con Cache Components, quien la llame debe estar dentro de un <Suspense>.
 */
export const usuarioActual = cache(async (): Promise<UsuarioPanel> => {
  // Leer las cookies primero hace que esta función sea siempre de petición:
  // nunca se prerenderiza (ni se congela una redirección) durante el build.
  await cookies();

  if (vistaPreviaActiva()) {
    // Mismo id que el usuario sembrado en supabase/local/10_semilla_desarrollo.sql.
    return { id: ID_VISTA_PREVIA, email: "vista-previa@konpify.local", vistaPrevia: true };
  }
  if (!configSupabase()) redirect("/acceso");

  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  if (error || !id) redirect("/acceso");

  return {
    id,
    email: typeof data.claims.email === "string" ? data.claims.email : "",
    vistaPrevia: false,
  };
});
