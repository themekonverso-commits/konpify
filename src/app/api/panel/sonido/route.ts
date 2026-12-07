import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

/**
 * GET /api/panel/sonido?v=<sha256> — el MP3 del aviso de pedido de la tienda activa (sesión del panel).
 *
 * Si la tienda no ha subido uno, redirige al de Konpify. Con `v` igual a la huella del archivo la
 * respuesta se guarda en caché para siempre (la huella cambia si cambia el archivo). Admite Range,
 * que Safari exige para reproducir audio.
 */
export async function GET(req: Request) {
  const tienda = await tiendaActiva();
  if (!tienda) return Response.json({ error: "Primero crea una tienda." }, { status: 400 });

  const [sonido] = await comoUsuario((tx) => tx<{ sha256: string; data: Buffer }[]>`
    select sha256, data from public.store_order_sounds where store_id = ${tienda.id}`);
  if (!sonido) return new Response(null, { status: 302, headers: { Location: "/sonidos/pedido.mp3", "Cache-Control": "no-store" } });

  const etag = `"${sonido.sha256}"`;
  const v = new URL(req.url).searchParams.get("v");
  const cabeceras: Record<string, string> = {
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Cache-Control": v === sonido.sha256 ? "private, max-age=31536000, immutable" : "private, no-cache",
    "X-Content-Type-Options": "nosniff",
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: cabeceras });

  const datos = new Uint8Array(sonido.data);
  const total = datos.byteLength;
  const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (rango && (rango[1] || rango[2])) {
    let inicio = rango[1] ? Number(rango[1]) : Math.max(0, total - Number(rango[2]));
    let fin = rango[1] && rango[2] ? Number(rango[2]) : total - 1;
    fin = Math.min(fin, total - 1);
    if (inicio > fin || inicio >= total) {
      return new Response(null, { status: 416, headers: { ...cabeceras, "Content-Range": `bytes */${total}` } });
    }
    inicio = Math.max(0, inicio);
    return new Response(datos.slice(inicio, fin + 1), {
      status: 206,
      headers: { ...cabeceras, "Content-Range": `bytes ${inicio}-${fin}/${total}`, "Content-Length": String(fin - inicio + 1) },
    });
  }
  return new Response(datos, { headers: { ...cabeceras, "Content-Length": String(total) } });
}
