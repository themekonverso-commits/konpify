import "server-only";

import type { Tx } from "@/lib/db/sesion";
import { esLista, interpretarValor, tipoBase } from "@/lib/metacampos/tipos";
import { ErrorApi } from "./http";

/**
 * Serialización de la API pública. Todas las consultas corren con comoApi():
 * RLS ya filtra lo no publicado; aquí solo se da forma a la respuesta.
 */

const precio = (centimos: number | string | null, moneda: string) =>
  centimos === null ? null : { amount: (Number(centimos) / 100).toFixed(2), currency_code: moneda };

type Metacampo = { type: string; name: string; value: unknown };
type Metacampos = Record<string, Record<string, Metacampo>>;

/** Resuelve las referencias (producto, colección, variante, metaobjeto) de un lote de valores. */
async function resolverReferencias(tx: Tx, valores: { type: string; value: unknown }[]) {
  const ids: Record<string, Set<string>> = { product: new Set(), collection: new Set(), variant: new Set(), metaobject: new Set() };
  for (const v of valores) {
    const base = tipoBase(v.type);
    if (!base.endsWith("_reference") || base === "file_reference") continue;
    const tipo = base.replace("_reference", "");
    for (const id of esLista(v.type) ? (v.value as string[]) : [v.value as string]) ids[tipo]?.add(id);
  }
  const lista = (s: Set<string>) => [...s];
  const [productos, colecciones, variantes, metaobjetos] = await Promise.all([
    ids.product.size
      ? tx<{ id: string; handle: string; title: string; precio: string | null }[]>`
          select p.id, p.handle, p.title, (select min(v.price_cents) from public.product_variants v where v.product_id = p.id) as precio
          from public.products p where p.id = any(${lista(ids.product)}::uuid[])`
      : [],
    ids.collection.size
      ? tx<{ id: string; handle: string; title: string }[]>`select id, handle, title from public.collections where id = any(${lista(ids.collection)}::uuid[])`
      : [],
    ids.variant.size
      ? tx<{ id: string; title: string; handle: string }[]>`
          select v.id, v.title, p.handle from public.product_variants v join public.products p on p.id = v.product_id
          where v.id = any(${lista(ids.variant)}::uuid[])`
      : [],
    ids.metaobject.size
      ? tx<{ id: string; handle: string; display_name: string; type: string }[]>`
          select m.id, m.handle, m.display_name, d.type from public.metaobjects m
          join public.metaobject_definitions d on d.id = m.definition_id where m.id = any(${lista(ids.metaobject)}::uuid[])`
      : [],
  ]);
  return {
    product: new Map(productos.map((p) => [p.id, { handle: p.handle, title: p.title, price_from: p.precio === null ? null : (Number(p.precio) / 100).toFixed(2) }])),
    collection: new Map(colecciones.map((c) => [c.id, { handle: c.handle, title: c.title }])),
    variant: new Map(variantes.map((v) => [v.id, { id: v.id, title: v.title, product_handle: v.handle }])),
    metaobject: new Map(metaobjetos.map((m) => [m.id, { type: m.type, handle: m.handle, display_name: m.display_name }])),
  };
}

type Resueltas = Awaited<ReturnType<typeof resolverReferencias>>;

function valorFinal(tipo: string, crudo: unknown, refs: Resueltas): unknown {
  const base = tipoBase(tipo);
  if (!base.endsWith("_reference") || base === "file_reference") return crudo;
  const mapa = refs[base.replace("_reference", "") as keyof Resueltas] as Map<string, unknown>;
  // Una referencia a algo no publicado (o borrado) se devuelve como null.
  if (esLista(tipo)) return (crudo as string[]).map((id) => mapa.get(id) ?? null).filter(Boolean);
  return mapa.get(crudo as string) ?? null;
}

/** Metacampos de un lote de recursos, agrupados por recurso → namespace → key. */
export async function metacamposDe(tx: Tx, duenoTipo: string, ids: string[]): Promise<Map<string, Metacampos>> {
  const resultado = new Map<string, Metacampos>();
  if (ids.length === 0) return resultado;
  const filas = await tx<{ owner_id: string; namespace: string; key: string; type: string; value: string; name: string }[]>`
    select m.owner_id, m.namespace, m.key, m.type, m.value, d.name
    from public.metafields m join public.metafield_definitions d on d.id = m.definition_id
    where m.owner_type = ${duenoTipo} and m.owner_id = any(${ids}::uuid[])
    order by d.name`;
  const interpretados = filas.map((f) => ({ ...f, interpretado: interpretarValor(f.type, f.value) }));
  const refs = await resolverReferencias(tx, interpretados.map((f) => ({ type: f.type, value: f.interpretado })));
  for (const f of interpretados) {
    const porRecurso = resultado.get(f.owner_id) ?? {};
    porRecurso[f.namespace] ??= {};
    porRecurso[f.namespace][f.key] = { type: f.type, name: f.name, value: valorFinal(f.type, f.interpretado, refs) };
    resultado.set(f.owner_id, porRecurso);
  }
  return resultado;
}

type FilaProducto = {
  id: string;
  handle: string;
  title: string;
  description_html: string;
  vendor: string;
  product_type: string;
  tags: string[];
  seo_title: string | null;
  seo_description: string | null;
  tracks_inventory: boolean;
  published_at: Date | null;
  updated_at: Date;
};

/** Productos completos (variantes, opciones, imágenes, colecciones y metacampos) en el orden de `ids`. */
export async function productosCompletos(tx: Tx, ids: string[], moneda: string) {
  if (ids.length === 0) return [];
  const [productos, variantes, opciones, imagenes, colecciones, metacampos, metacamposVariante] = await Promise.all([
    tx<FilaProducto[]>`
      select id, handle, title, description_html, vendor, product_type, tags, seo_title, seo_description,
        tracks_inventory, published_at, updated_at
      from public.products where id = any(${ids}::uuid[])`,
    tx<
      {
        id: string;
        product_id: string;
        title: string;
        sku: string | null;
        barcode: string | null;
        price_cents: string;
        compare_at_cents: string | null;
        taxable: boolean;
        requires_shipping: boolean;
        weight_grams: number;
        inventory_policy: string;
        media_id: string | null;
        disponible: number;
        opciones: { name: string; value: string }[];
      }[]
    >`
      select v.id, v.product_id, v.title, v.sku, v.barcode, v.price_cents, v.compare_at_cents, v.taxable,
        v.requires_shipping, v.weight_grams, v.inventory_policy, v.media_id,
        coalesce((select sum(l.available)::int from public.inventory_levels l where l.variant_id = v.id), 0) as disponible,
        coalesce((
          select json_agg(json_build_object('name', o.name, 'value', ov.name) order by o.position)
          from public.variant_option_values vov
          join public.product_option_values ov on ov.id = vov.option_value_id
          join public.product_options o on o.id = ov.option_id
          where vov.variant_id = v.id), '[]') as opciones
      from public.product_variants v where v.product_id = any(${ids}::uuid[]) order by v.position`,
    tx<{ product_id: string; name: string; values: string[] }[]>`
      select o.product_id, o.name, coalesce(array_agg(ov.name order by ov.position) filter (where ov.id is not null), '{}') as values
      from public.product_options o left join public.product_option_values ov on ov.option_id = o.id
      where o.product_id = any(${ids}::uuid[]) group by o.id order by o.position`,
    tx<{ product_id: string; id: string; url: string; alt: string }[]>`
      select pm.product_id, m.id, m.url, m.alt from public.product_media pm join public.media m on m.id = pm.media_id
      where pm.product_id = any(${ids}::uuid[]) order by pm.position`,
    tx<{ product_id: string; handle: string; title: string }[]>`
      select cp.product_id, c.handle, c.title from public.collection_products cp join public.collections c on c.id = cp.collection_id
      where cp.product_id = any(${ids}::uuid[]) order by c.title`,
    metacamposDe(tx, "PRODUCT", ids),
    tx<{ id: string }[]>`select id from public.product_variants where product_id = any(${ids}::uuid[])`.then((vs) =>
      metacamposDe(
        tx,
        "PRODUCTVARIANT",
        vs.map((v) => v.id),
      ),
    ),
  ]);

  const porId = new Map(productos.map((p) => [p.id, p]));
  return ids
    .map((id) => porId.get(id))
    .filter((p): p is FilaProducto => Boolean(p))
    .map((p) => {
      const suyas = variantes.filter((v) => v.product_id === p.id);
      const precios = suyas.map((v) => Number(v.price_cents));
      const imagenDeVariante = (id: string | null) => {
        const i = id ? imagenes.find((x) => x.product_id === p.id && x.id === id) : undefined;
        return i ? { id: i.id, url: i.url, alt: i.alt } : null;
      };
      return {
        id: p.id,
        handle: p.handle,
        title: p.title,
        description_html: p.description_html,
        vendor: p.vendor,
        product_type: p.product_type,
        tags: p.tags,
        seo: { title: p.seo_title ?? p.title, description: p.seo_description },
        published_at: p.published_at,
        updated_at: p.updated_at,
        available: suyas.some((v) => !p.tracks_inventory || v.inventory_policy === "continue" || v.disponible > 0),
        price_range: {
          min: precio(precios.length ? Math.min(...precios) : 0, moneda),
          max: precio(precios.length ? Math.max(...precios) : 0, moneda),
        },
        options: opciones.filter((o) => o.product_id === p.id).map((o) => ({ name: o.name, values: o.values })),
        variants: suyas.map((v) => ({
          id: v.id,
          title: v.title,
          sku: v.sku,
          barcode: v.barcode,
          price: precio(v.price_cents, moneda),
          compare_at_price: precio(v.compare_at_cents, moneda),
          available: !p.tracks_inventory || v.inventory_policy === "continue" || v.disponible > 0,
          // La cantidad exacta solo si se hace seguimiento; si no, null.
          quantity_available: p.tracks_inventory ? Math.max(v.disponible, 0) : null,
          requires_shipping: v.requires_shipping,
          taxable: v.taxable,
          weight_grams: v.weight_grams,
          selected_options: v.opciones,
          image_id: v.media_id,
          // La imagen de la variante entera (misma forma que `images`), para no tener que cruzar ids.
          image: imagenDeVariante(v.media_id),
          metafields: metacamposVariante.get(v.id) ?? {},
        })),
        images: imagenes.filter((i) => i.product_id === p.id).map((i) => ({ id: i.id, url: i.url, alt: i.alt })),
        collections: colecciones.filter((c) => c.product_id === p.id).map((c) => ({ handle: c.handle, title: c.title })),
        metafields: metacampos.get(p.id) ?? {},
      };
    });
}

// Paginación por cursor (created_at, id), estable aunque se creen productos nuevos.
export function leerCursor(valor: string | null): { c: string; id: string } | null {
  if (!valor) return null;
  try {
    const d = JSON.parse(Buffer.from(valor, "base64url").toString("utf8")) as { c: string; id: string };
    if (typeof d.c !== "string" || !/^[0-9a-f-]{36}$/.test(d.id) || Number.isNaN(Date.parse(d.c))) throw new Error();
    return d;
  } catch {
    throw new ErrorApi(400, "cursor_no_valido", "El cursor no es válido.");
  }
}

export const crearCursor = (c: Date, id: string) => Buffer.from(JSON.stringify({ c: c.toISOString(), id })).toString("base64url");

export function leerLimite(valor: string | null, porDefecto = 24) {
  if (valor === null) return porDefecto;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new ErrorApi(400, "limite_no_valido", "limit debe estar entre 1 y 100.");
  return n;
}
