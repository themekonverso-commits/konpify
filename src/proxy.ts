import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { configSupabase, esRutaPublica, vistaPreviaActiva } from "@/lib/entorno";

/**
 * Comprobación optimista de sesión (la real está en src/lib/auth/sesion.ts):
 * refresca el token de Supabase si hace falta y manda a /acceso a quien no
 * tenga sesión. No consulta la base de datos.
 */
export async function proxy(request: NextRequest) {
  const ruta = request.nextUrl.pathname;
  const publica = esRutaPublica(ruta);

  if (vistaPreviaActiva()) return NextResponse.next();

  const config = configSupabase();
  if (!config) {
    // Sin Supabase y sin vista previa: solo se ve /acceso, que explica el motivo.
    return publica ? NextResponse.next() : redirigirAcceso(request, ruta);
  }

  let respuesta = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.clavePublicable, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(lista, cabeceras) {
        for (const { name, value } of lista) request.cookies.set(name, value);
        respuesta = NextResponse.next({ request });
        for (const { name, value, options } of lista) {
          respuesta.cookies.set(name, value, options);
        }
        for (const [clave, valor] of Object.entries(cabeceras ?? {})) {
          respuesta.headers.set(clave, valor);
        }
      },
    },
  });

  // getClaims verifica la firma del token (no se fía de la cookie a ciegas).
  const { data } = await supabase.auth.getClaims();
  const conSesion = Boolean(data?.claims?.sub);

  if (!conSesion && !publica) {
    return copiarCookies(respuesta, redirigirAcceso(request, ruta));
  }
  if (conSesion && publica) {
    return copiarCookies(respuesta, NextResponse.redirect(new URL("/", request.url)));
  }
  return respuesta;
}

function redirigirAcceso(request: NextRequest, ruta: string) {
  const destino = new URL("/acceso", request.url);
  if (ruta !== "/") destino.searchParams.set("siguiente", ruta);
  return NextResponse.redirect(destino);
}

function copiarCookies(origen: NextResponse, destino: NextResponse) {
  for (const cookie of origen.cookies.getAll()) destino.cookies.set(cookie);
  return destino;
}

export const config = {
  // Fuera: estáticos, iconos y la API (que se autentica con sus propias claves
  // desde el bloque 4).
  matcher: [
    "/((?!_next/static|_next/image|api/|marca/|favicon\\.ico|icon\\.png|apple-icon\\.png|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt)$).*)",
  ],
};
