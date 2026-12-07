import { z } from "zod";
import { comoServicio } from "@/lib/db/contextos";

/**
 * Imágenes subidas a Konpify (tabla uploaded_files): pública, como cualquier imagen de producto.
 * La URL (/api/medios/<id>.<ext>) no cambia nunca, así que se guarda en caché un año.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const { archivo } = await params;
  const id = archivo.replace(/\.(webp|png|jpg)$/, "");
  if (!z.uuid().safeParse(id).success) return new Response("No encontrado.", { status: 404 });
  const [f] = await comoServicio((tx) => tx<{ mime: string; bytes: Uint8Array; sha256: string }[]>`
    select mime, bytes, sha256 from public.uploaded_files where id = ${id}`);
  if (!f) return new Response("No encontrado.", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  return new Response(Buffer.from(f.bytes), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${f.sha256}"`,
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
