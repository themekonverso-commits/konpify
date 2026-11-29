import { crearCursor, leerCursor, leerLimite, productosCompletos } from "@/lib/api/catalogo";
import { manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/**
 * GET /api/storefront/v1/products
 * Filtros: collection (handle), tag, vendor, type, q. Paginación: limit (1-100), cursor.
 * Solo productos activos (los ocultos solo se piden por handle).
 */
export const GET = manejadorLectura<Record<string, never>>(async (ctx, _params, url) => {
  const sp = url.searchParams;
  const limite = leerLimite(sp.get("limit"));
  const cursor = leerCursor(sp.get("cursor"));
  const texto = (k: string) => (sp.get(k) ?? "").trim().slice(0, 255);
  const [coleccion, etiqueta, proveedor, tipo, q] = ["collection", "tag", "vendor", "type", "q"].map(texto);

  return comoApi(ctx.tienda, async (tx) => {
    const filas = await tx<{ id: string; created_at: Date }[]>`
      select p.id, p.created_at from public.products p
      where p.status = 'active'
        ${coleccion ? tx`and exists (select 1 from public.collection_products cp join public.collections c on c.id = cp.collection_id
              where cp.product_id = p.id and c.handle = ${coleccion})` : tx``}
        ${etiqueta ? tx`and ${etiqueta} = any(p.tags)` : tx``}
        ${proveedor ? tx`and lower(p.vendor) = lower(${proveedor})` : tx``}
        ${tipo ? tx`and lower(p.product_type) = lower(${tipo})` : tx``}
        ${q ? tx`and p.title ilike ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"}` : tx``}
        ${cursor ? tx`and (p.created_at, p.id) < (${cursor.c}::timestamptz, ${cursor.id}::uuid)` : tx``}
      order by p.created_at desc, p.id desc
      limit ${limite + 1}`;
    const pagina = filas.slice(0, limite);
    const ultimo = pagina.at(-1);
    return {
      products: await productosCompletos(tx, pagina.map((f) => f.id), ctx.moneda),
      page_info: { has_next_page: filas.length > limite, next_cursor: filas.length > limite && ultimo ? crearCursor(ultimo.created_at, ultimo.id) : null },
    };
  });
});

export const OPTIONS = preflight;
