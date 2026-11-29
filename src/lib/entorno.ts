/**
 * Configuración de entorno de Konpify.
 *
 * Aquí solo se leen valores públicos (URL y clave publicable de Supabase) y el
 * indicador de vista previa. Los secretos (service role, claves de Stripe,
 * clave maestra de cifrado) nunca pasan por este archivo.
 */

export type ConfigSupabase = { url: string; clavePublicable: string };

export function configSupabase(): ConfigSupabase | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clavePublicable =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !clavePublicable) return null;
  return { url, clavePublicable };
}

/**
 * Vista previa sin autenticación: deja ver el panel en desarrollo mientras no
 * haya proyecto de Supabase. Exige las tres condiciones a la vez:
 * no es producción, KONPIFY_VISTA_PREVIA=1 y Supabase sin configurar.
 * next.config.ts además rompe el build si la variable existe en producción.
 */
export function vistaPreviaActiva(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.KONPIFY_VISTA_PREVIA === "1" &&
    configSupabase() === null
  );
}

/** Rutas a las que se entra sin sesión. */
export const RUTAS_PUBLICAS = ["/acceso"] as const;

export function esRutaPublica(ruta: string): boolean {
  return RUTAS_PUBLICAS.some((p) => ruta === p || ruta.startsWith(`${p}/`));
}

/**
 * Destino tras iniciar sesión. Solo rutas internas: evita que un enlace
 * `?siguiente=https://otro-sitio` saque al usuario del panel.
 */
export function destinoSeguro(valor: unknown): string {
  if (typeof valor !== "string") return "/";
  if (!valor.startsWith("/") || valor.startsWith("//") || valor.startsWith("/\\")) return "/";
  if (esRutaPublica(valor)) return "/";
  return valor;
}
