import { leerLimite, metacamposDe, productosCompletos } from "@/lib/api/catalogo";
import { ErrorApi, manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/**
 * GET /api/storefront/v1/collections/{handle} — la colección y sus productos activos,
 * en el orden elegido en el panel. Paginación simple: limit (1-100) y page.
 */
export const GET = manejadorLectura<{ handle: string }>(async (ctx, { handle }, url) => {
  const limite = leerLimite(url.searchParams.get("limit"));
  const pagina = Number(url.searchParams.get("page") ?? "1");
  if (!Number.isInteger(pagina) || pagina < 1 || pagina > 1000) throw new ErrorApi(400, "pagina_no_valida", "page debe ser un entero positivo.");

  return comoApi(ctx.tienda, async (tx) => {
    const [c] = await tx<
      { id: string; handle: string; title: string; description_html: string; sort_order: string; seo_title: string | null; seo_description: string | null; imagen: string | null }[]
    >`
      select c.id, c.handle, c.title, c.description_html, c.sort_order, c.seo_title, c.seo_description, m.url as imagen
      from public.collections c left join public.media m on m.id = c.image_media_id
      where c.handle = ${handle.slice(0, 255)}`;
    if (!c) throw new ErrorApi(404, "no_encontrado", "Colección no encontrada.");

    const orden = {
      MANUAL: tx`cp.position, p.title`,
      ALPHA_ASC: tx`p.title asc`,
      ALPHA_DESC: tx`p.title desc`,
      PRICE_ASC: tx`precio asc, p.title`,
      PRICE_DESC: tx`precio desc, p.title`,
      CREATED: tx`p.created_at asc`,
      CREATED_DESC: tx`p.created_at desc`,
      BEST_SELLING: tx`p.created_at desc`, // hasta que haya pedidos (bloque 7)
    }[c.sort_order] ?? tx`cp.position`;

    const filas = await tx<{ id: string; total: number }[]>`
      select p.id, count(*) over ()::int as total,
        (select min(v.price_cents) from public.product_variants v where v.product_id = p.id) as precio
      from public.collection_products cp join public.products p on p.id = cp.product_id
      where cp.collection_id = ${c.id} and p.status = 'active'
      order by ${orden}
      limit ${limite} offset ${(pagina - 1) * limite}`;
    const total = filas[0]?.total ?? 0;

    return {
      collection: {
        id: c.id,
        handle: c.handle,
        title: c.title,
        description_html: c.description_html,
        image: c.imagen ? { url: c.imagen } : null,
        seo: { title: c.seo_title ?? c.title, description: c.seo_description },
        metafields: (await metacamposDe(tx, "COLLECTION", [c.id])).get(c.id) ?? {},
      },
      products: await productosCompletos(tx, filas.map((f) => f.id), ctx.moneda),
      page_info: { page: pagina, per_page: limite, total, has_next_page: pagina * limite < total },
    };
  });
});

export const OPTIONS = preflight;
