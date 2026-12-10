import "server-only";

import { comoUsuario } from "@/lib/db/sesion";
import { valoresDe } from "@/lib/metacampos/consultas";
import type { EstadoProducto, ProductoEntrada } from "./esquemas";
import { centimosATexto, htmlATexto } from "./formato";

export type FilaProducto = {
  id: string;
  title: string;
  status: EstadoProducto;
  vendor: string;
  product_type: string;
  imagen: string | null;
  variantes: number;
  existencias: number;
  tracks_inventory: boolean;
};

export async function listarProductos(tienda: string, filtro: { q?: string; estado?: string }) {
  const q = (filtro.q ?? "").trim();
  const estado = ["active", "draft", "archived", "unlisted"].includes(filtro.estado ?? "") ? filtro.estado! : null;
  return comoUsuario(
    (tx) => tx<FilaProducto[]>`
      select p.id, p.title, p.status, p.vendor, p.product_type, p.tracks_inventory,
        (select m.url from public.product_media pm join public.media m on m.id = pm.media_id
          where pm.product_id = p.id order by pm.position limit 1) as imagen,
        (select count(*)::int from public.product_variants v where v.product_id = p.id) as variantes,
        (select coalesce(sum(l.available), 0)::int from public.inventory_levels l
          join public.product_variants v on v.id = l.variant_id where v.product_id = p.id) as existencias
      from public.products p
      where p.store_id = ${tienda}
        ${estado ? tx`and p.status = ${estado}` : tx``}
        ${q ? tx`and (p.title ilike ${"%" + q + "%"} or p.vendor ilike ${"%" + q + "%"} or ${q} = any(p.tags)
              or exists (select 1 from public.product_variants v where v.product_id = p.id and v.sku ilike ${"%" + q + "%"}))` : tx``}
      order by p.created_at desc
      limit 250
    `,
  );
}

export type ColeccionOpcion = { id: string; title: string; kind: "manual" | "smart" };

export async function listarColeccionesSimples(tienda: string) {
  return comoUsuario(
    (tx) => tx<ColeccionOpcion[]>`
      select id, title, kind from public.collections where store_id = ${tienda} order by title
    `,
  );
}

/** Datos del producto con la forma del editor. null si no existe o no es de la tienda. */
export async function obtenerProductoParaEditar(
  tienda: string,
  id: string,
): Promise<{ entrada: ProductoEntrada; coleccionesPorRegla: string[] } | null> {
  return comoUsuario(async (tx) => {
    const [p] = await tx<
      {
        id: string;
        title: string;
        description_html: string;
        status: EstadoProducto;
        handle: string;
        vendor: string;
        product_type: string;
        tags: string[];
        seo_title: string | null;
        seo_description: string | null;
        tracks_inventory: boolean;
      }[]
    >`select id, title, description_html, status, handle, vendor, product_type, tags, seo_title, seo_description, tracks_inventory
      from public.products where id = ${id} and store_id = ${tienda}`;
    if (!p) return null;

    const opciones = await tx<{ id: string; name: string; valores: string[] }[]>`
      select o.id, o.name, coalesce(array_agg(v.name order by v.position) filter (where v.id is not null), '{}') as valores
      from public.product_options o left join public.product_option_values v on v.option_id = o.id
      where o.product_id = ${id} group by o.id order by o.position`;

    const variantes = await tx<
      {
        id: string;
        price_cents: string;
        compare_at_cents: string | null;
        cost_cents: string | null;
        sku: string | null;
        barcode: string | null;
        inventory_policy: string;
        requires_shipping: boolean;
        weight_grams: number;
        taxable: boolean;
        imagen: string | null;
        valores: string[];
        existencias: number | null;
      }[]
    >`
      select v.id, v.price_cents, v.compare_at_cents, v.cost_cents, v.sku, v.barcode, v.inventory_policy,
        v.requires_shipping, v.weight_grams, v.taxable,
        (select m.url from public.media m where m.id = v.media_id) as imagen,
        coalesce((select array_agg(ov.name order by o.position)
          from public.variant_option_values vov
          join public.product_option_values ov on ov.id = vov.option_value_id
          join public.product_options o on o.id = ov.option_id
          where vov.variant_id = v.id), '{}') as valores,
        (select sum(l.available)::int from public.inventory_levels l where l.variant_id = v.id) as existencias
      from public.product_variants v where v.product_id = ${id} order by v.position`;

    const medios = await tx<{ url: string; alt: string }[]>`
      select m.url, m.alt from public.product_media pm join public.media m on m.id = pm.media_id
      where pm.product_id = ${id} order by pm.position`;

    const colecciones = await tx<{ collection_id: string; source: string }[]>`
      select collection_id, source from public.collection_products where product_id = ${id}`;

    return {
      entrada: {
        id: p.id,
        titulo: p.title,
        descripcion: htmlATexto(p.description_html),
        estado: p.status,
        handle: p.handle,
        proveedor: p.vendor,
        tipo: p.product_type,
        etiquetas: p.tags,
        seoTitulo: p.seo_title ?? "",
        seoDescripcion: p.seo_description ?? "",
        seguirInventario: p.tracks_inventory,
        medios,
        opciones: opciones.map((o) => ({ nombre: o.name, valores: o.valores })),
        variantes: variantes.map((v) => ({
          valores: v.valores,
          precio: centimosATexto(Number(v.price_cents)),
          comparacion: v.compare_at_cents === null ? "" : centimosATexto(Number(v.compare_at_cents)),
          coste: v.cost_cents === null ? "" : centimosATexto(Number(v.cost_cents)),
          sku: v.sku ?? "",
          codigoBarras: v.barcode ?? "",
          cantidad: v.existencias === null ? "" : String(v.existencias),
          venderSinExistencias: v.inventory_policy === "continue",
          requiereEnvio: v.requires_shipping,
          pesoGramos: v.weight_grams ? String(v.weight_grams) : "",
          sujetoImpuestos: v.taxable,
          imagen: v.imagen ?? "",
        })),
        colecciones: colecciones.filter((c) => c.source === "manual").map((c) => c.collection_id),
        metacampos: await valoresDe(tx, "PRODUCT", p.id),
      },
      coleccionesPorRegla: colecciones.filter((c) => c.source === "rule").map((c) => c.collection_id),
    };
  });
}
