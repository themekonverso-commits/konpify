import { productosCompletos } from "@/lib/api/catalogo";
import { ErrorApi, manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/** GET /api/storefront/v1/products/{handle} — producto activo u oculto. */
export const GET = manejadorLectura<{ handle: string }>(async (ctx, { handle }) => {
  return comoApi(ctx.tienda, async (tx) => {
    const [fila] = await tx<{ id: string }[]>`select id from public.products where handle = ${handle.slice(0, 255)}`;
    if (!fila) throw new ErrorApi(404, "no_encontrado", "Producto no encontrado.");
    const [producto] = await productosCompletos(tx, [fila.id], ctx.moneda);
    return { product: producto };
  });
});

export const OPTIONS = preflight;
