import { entradasMetaobjeto } from "@/lib/api/metaobjetos";
import { ErrorApi, manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/** GET /api/storefront/v1/metaobjects/{type}/{handle} — una entrada activa. */
export const GET = manejadorLectura<{ type: string; handle: string }>(async (ctx, { type, handle }) => {
  return comoApi(ctx.tienda, async (tx) => {
    const resultado = await entradasMetaobjeto(tx, type, handle);
    const entrada = resultado?.entries[0];
    if (!resultado || !entrada) throw new ErrorApi(404, "no_encontrado", "Entrada no encontrada.");
    return { type: resultado.type, name: resultado.name, entry: entrada };
  });
});

export const OPTIONS = preflight;
