import { canjearCodigoEscritorio, ErrorAccesoEscritorio } from "@/lib/auth/escritorio";

/**
 * POST /api/escritorio/canjear { codigo, verificador } → { ticket }
 *
 * Lo llama la ventana de la app de escritorio tras volver del navegador (konpify://acceso?codigo=…).
 * Sin sesión: la autenticación es el código de un solo uso más el verificador que solo tiene la app.
 */
export async function POST(req: Request) {
  // Solo desde el propio Konpify (la ventana de la app carga el panel).
  const origen = req.headers.get("origin");
  if (origen && origen !== new URL(req.url).origin) return Response.json({ error: "Origen no permitido." }, { status: 403 });

  let cuerpo: { codigo?: unknown; verificador?: unknown };
  try {
    cuerpo = await req.json();
  } catch {
    return Response.json({ error: "Datos no válidos." }, { status: 400 });
  }
  try {
    const ticket = await canjearCodigoEscritorio(String(cuerpo.codigo ?? ""), String(cuerpo.verificador ?? ""));
    return Response.json({ ticket }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ErrorAccesoEscritorio) return Response.json({ error: error.message }, { status: 400 });
    console.error("[escritorio] no se pudo canjear el código", error instanceof Error ? error.message : error);
    return Response.json({ error: "No se pudo iniciar sesión. Inténtalo de nuevo." }, { status: 500 });
  }
}
