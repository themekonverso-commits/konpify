import { metacamposDe } from "@/lib/api/catalogo";
import { manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/** GET /api/storefront/v1/collections — colecciones publicadas con su número de productos activos. */
export const GET = manejadorLectura<Record<string, never>>(async (ctx) => {
  return comoApi(ctx.tienda, async (tx) => {
    const filas = await tx<
      { id: string; handle: string; title: string; description_html: string; seo_title: string | null; seo_description: string | null; imagen: string | null; productos: number; updated_at: Date }[]
    >`
      select c.id, c.handle, c.title, c.description_html, c.seo_title, c.seo_description, m.url as imagen, c.updated_at,
        (select count(*)::int from public.collection_products cp join public.products p on p.id = cp.product_id
          where cp.collection_id = c.id and p.status = 'active') as productos
      from public.collections c left join public.media m on m.id = c.image_media_id
      order by c.title`;
    const metacampos = await metacamposDe(tx, "COLLECTION", filas.map((f) => f.id));
    return {
      collections: filas.map((c) => ({
        id: c.id,
        handle: c.handle,
        title: c.title,
        description_html: c.description_html,
        image: c.imagen ? { url: c.imagen } : null,
        seo: { title: c.seo_title ?? c.title, description: c.seo_description },
        products_count: c.productos,
        updated_at: c.updated_at,
        metafields: metacampos.get(c.id) ?? {},
      })),
    };
  });
});

export const OPTIONS = preflight;
