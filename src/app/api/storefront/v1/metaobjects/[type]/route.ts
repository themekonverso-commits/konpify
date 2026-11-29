import { entradasMetaobjeto } from "@/lib/api/metaobjetos";
import { ErrorApi, manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/** GET /api/storefront/v1/metaobjects/{type} — entradas activas de un metaobjeto con acceso desde la tienda. */
export const GET = manejadorLectura<{ type: string }>(async (ctx, { type }) => {
  return comoApi(ctx.tienda, async (tx) => {
    const resultado = await entradasMetaobjeto(tx, type);
    if (!resultado) throw new ErrorApi(404, "no_encontrado", "Metaobjeto no encontrado.");
    return resultado;
  });
});

export const OPTIONS = preflight;
