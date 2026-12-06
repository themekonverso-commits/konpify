import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { clerkConfigurado, vistaPreviaActiva } from "@/lib/entorno";

/**
 * Comprobación optimista de sesión (la real está en src/lib/auth/sesion.ts):
 * Clerk verifica la sesión y manda a /acceso a quien no la tenga.
 * No consulta la base de datos.
 */
const esPublica = createRouteMatcher(["/acceso(.*)", "/registro(.*)"]);

const conClerk = clerkMiddleware(async (auth, request) => {
  const { userId } = await auth();
  const publica = esPublica(request);

  if (!userId && !publica) {
    const destino = new URL("/acceso", request.url);
    const ruta = request.nextUrl.pathname + request.nextUrl.search;
    if (ruta !== "/") destino.searchParams.set("siguiente", ruta);
    return NextResponse.redirect(destino);
  }
  if (userId && publica) return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
});

export function proxy(request: NextRequest, evento: NextFetchEvent) {
  if (vistaPreviaActiva()) return NextResponse.next();
  if (!clerkConfigurado()) {
    // Sin Clerk y sin vista previa: solo se ve /acceso, que explica el motivo.
    if (request.nextUrl.pathname.startsWith("/acceso")) return NextResponse.next();
    return NextResponse.redirect(new URL("/acceso", request.url));
  }
  return conClerk(request, evento);
}

export const config = {
  // Fuera: estáticos, iconos y la API pública (que se autentica con sus propias claves).
  matcher: [
    "/((?!_next/static|_next/image|api/|marca/|favicon\\.ico|icon\\.png|apple-icon\\.png|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt)$).*)",
  ],
};
