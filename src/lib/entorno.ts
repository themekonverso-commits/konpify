/**
 * Configuración de entorno de Konpify.
 *
 * Aquí solo se leen valores que deciden el modo de acceso (si Clerk está
 * configurado y si la vista previa está activa). Los secretos (clave secreta
 * de Clerk, claves de Stripe, clave maestra de cifrado) nunca salen de aquí.
 */

/** Clerk está listo cuando están sus dos claves (publicable y secreta). */
export function clerkConfigurado(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
}

/**
 * Vista previa sin autenticación: deja ver el panel en desarrollo sin cuenta.
 * Exige las tres condiciones a la vez: no es producción,
 * KONPIFY_VISTA_PREVIA=1 y Clerk sin configurar.
 * next.config.ts además rompe el build si la variable existe en producción.
 */
export function vistaPreviaActiva(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.KONPIFY_VISTA_PREVIA === "1" && !clerkConfigurado();
}

/** Rutas a las que se entra sin sesión (con sus subrutas, que usa Clerk). */
export const RUTAS_PUBLICAS = ["/acceso", "/registro"] as const;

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
