/**
 * Reglas de la clave de visitas (kp_pub_…), sin dependencias para poder probarlas.
 *
 * Esa clave está a la vista en el código de la web, así que el servidor exige que la petición
 * traiga una cabecera Origin que sea uno de los orígenes permitidos de la tienda. Un script fuera
 * del navegador puede inventarse el Origin, pero con esta clave solo puede sumar visitas: no lee
 * ni cambia nada de la tienda. Las demás claves no dependen del origen (CORS lo aplica el navegador).
 */
export function comprobarOrigen(tipo: string, origen: string | null, permitidos: string[] | null): boolean {
  if (tipo !== "public") return true;
  if (!origen) return false;
  return (permitidos ?? []).includes(origen);
}

/** Peticiones por minuto y clave. La de visitas la comparten todos los visitantes de la web. */
export const LIMITE_POR_MINUTO = { public: 3000, otras: 600 } as const;
