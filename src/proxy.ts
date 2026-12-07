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
    // Rutas de datos del panel: sin sesión, 401 en JSON (no una redirección a una página).
    if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Inicia sesión." }, { status: 401 });
    const destino = new URL("/acceso", request.url);
    const ruta = request.nextUrl.pathname + request.nextUrl.search;
    if (ruta !== "/") destino.searchParams.set("siguiente", ruta);
    return NextResponse.redirect(destino);
  }
  // /acceso/escritorio se usa con la sesión ya abierta (pasa la sesión del navegador a la app).
  if (userId && publica && !request.nextUrl.pathname.startsWith("/acceso/escritorio")) return NextResponse.redirect(new URL("/", request.url));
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
  // Fuera: estáticos, iconos, sonidos y las API que se autentican con sus propias claves o firmas
  // (storefront, MCP, webhooks de Stripe, tareas internas). Las rutas de datos del panel
  // (/api/panel/…) sí pasan: usan la sesión de Clerk.
  matcher: [
    "/((?!_next/static|_next/image|api/|marca/|sonidos/|favicon\\.ico|icon\\.png|apple-icon\\.png|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|mp3|wav)$).*)",
    "/api/panel/:path*",
  ],
};
