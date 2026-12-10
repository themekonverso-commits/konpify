import "server-only";

import type { Tx } from "@/lib/db/sesion";
import { guardarValores } from "@/lib/metacampos/consultas";
import type { ProductoEntrada } from "./esquemas";
import { aCentimos, aHandle, textoAHtml } from "./formato";

/** Handle libre en la tienda: «camiseta», «camiseta-2», «camiseta-3»… */
export async function handleUnico(tx: Tx, tienda: string, tabla: "products" | "collections", base: string, excluir?: string) {
  const raiz = aHandle(base) || "producto";
  const usados = new Set(
    (
      await tx<{ handle: string }[]>`
        select handle from ${tx("public." + tabla)}
        where store_id = ${tienda} and (handle = ${raiz} or handle like ${raiz + "-%"})
          and id is distinct from ${excluir ?? null}::uuid`
    ).map((r) => r.handle),
  );
  if (!usados.has(raiz)) return raiz;
  for (let n = 2; n < 1000; n++) if (!usados.has(`${raiz}-${n}`)) return `${raiz}-${n}`;
  throw new Error("No se encontró un identificador libre.");
}

/**
 * Escribe un producto validado (esquemaProducto) con sus opciones, variantes, existencias,
 * imágenes, colecciones manuales y metacampos. La usan el editor y el importador de CSV.
 * Con `soloCatalogo` no toca colecciones ni metacampos (el CSV no los trae) y no recalcula
 * las colecciones automáticas: quien llama lo hace una vez al final.
 */
export async function escribirProducto(
  tx: Tx,
  tienda: { id: string },
  p: ProductoEntrada,
  { soloCatalogo = false }: { soloCatalogo?: boolean } = {},
): Promise<string> {
  const handle = await handleUnico(tx, tienda.id, "products", p.handle || p.titulo, p.id);
  const valores = {
    title: p.titulo,
    handle,
    description_html: textoAHtml(p.descripcion),
    status: p.estado,
    vendor: p.proveedor,
    product_type: p.tipo,
    tags: [...new Set(p.etiquetas)],
    seo_title: p.seoTitulo || null,
    seo_description: p.seoDescripcion || null,
    tracks_inventory: p.seguirInventario,
  };

  let productoId: string;
  if (p.id) {
    const [fila] = await tx<{ id: string }[]>`
      update public.products set ${tx(valores)} where id = ${p.id} and store_id = ${tienda.id} returning id`;
    if (!fila) throw Object.assign(new Error("Producto no encontrado."), { code: "P0002" });
    productoId = fila.id;
  } else {
    const [fila] = await tx<{ id: string }[]>`
      insert into public.products ${tx({ ...valores, store_id: tienda.id })} returning id`;
    productoId = fila.id;
  }

  // Opciones y valores: se reescriben (las variantes se conservan por combinación).
  await tx`delete from public.product_options where product_id = ${productoId}`;
  const idValor = new Map<string, string>(); // "opcion\u0000valor" -> id
  for (const [i, o] of p.opciones.entries()) {
    const [op] = await tx<{ id: string }[]>`
      insert into public.product_options (store_id, product_id, name, position)
      values (${tienda.id}, ${productoId}, ${o.nombre}, ${i}) returning id`;
    for (const [j, v] of o.valores.entries()) {
      const [val] = await tx<{ id: string }[]>`
        insert into public.product_option_values (store_id, option_id, name, position)
        values (${tienda.id}, ${op.id}, ${v}, ${j}) returning id`;
      idValor.set(`${i}\u0000${v}`, val.id);
    }
  }

  // Variantes: se emparejan por título («M / Negro») para conservar su id.
  const existentes = new Map(
    (await tx<{ id: string; title: string }[]>`select id, title from public.product_variants where product_id = ${productoId}`).map(
      (v) => [v.title, v.id],
    ),
  );
  const conservadas: string[] = [];
  const idVariantes: string[] = []; // en el orden de p.variantes
  const [ubicacion] = await tx<{ id: string }[]>`
    select id from public.inventory_locations where store_id = ${tienda.id} order by created_at limit 1`;

  for (const [i, v] of p.variantes.entries()) {
    const titulo = v.valores.length ? v.valores.join(" / ") : "Default Title";
    const fila = {
      title: titulo,
      sku: v.sku || null,
      barcode: v.codigoBarras || null,
      price_cents: aCentimos(v.precio)!,
      compare_at_cents: v.comparacion ? aCentimos(v.comparacion) : null,
      cost_cents: v.coste ? aCentimos(v.coste) : null,
      taxable: v.sujetoImpuestos,
      requires_shipping: v.requiereEnvio,
      weight_grams: v.pesoGramos ? Number(v.pesoGramos) : 0,
      inventory_policy: v.venderSinExistencias ? "continue" : "deny",
      position: i,
    };
    let varianteId = existentes.get(titulo);
    const nueva = !varianteId;
    if (varianteId) {
      await tx`update public.product_variants set ${tx(fila)} where id = ${varianteId}`;
    } else {
      [{ id: varianteId }] = await tx<{ id: string }[]>`
        insert into public.product_variants ${tx({ ...fila, store_id: tienda.id, product_id: productoId })} returning id`;
    }
    conservadas.push(varianteId!);
    idVariantes.push(varianteId!);

    await tx`delete from public.variant_option_values where variant_id = ${varianteId!}`;
    for (const [k, valor] of v.valores.entries()) {
      await tx`insert into public.variant_option_values (store_id, variant_id, option_value_id)
        values (${tienda.id}, ${varianteId!}, ${idValor.get(`${k}\u0000${valor}`)!})`;
    }

    if (p.seguirInventario && v.cantidad !== "" && ubicacion) {
      await tx`select public.ajustar_inventario(${varianteId!}, ${ubicacion.id}, ${Number(v.cantidad)}, ${nueva ? "initial" : "manual"})`;
    }
  }
  await tx`delete from public.product_variants where product_id = ${productoId} and not (id = any(${conservadas}::uuid[]))`;

  // Imágenes por URL (la subida de archivos llega con Supabase Storage).
  await tx`delete from public.media where id in (select media_id from public.product_media where product_id = ${productoId})`;
  // Al borrar los `media` las variantes quedan sin imagen (on delete set null): se vuelve a enlazar abajo.
  const mediaPorUrl = new Map<string, string>();
  for (const [i, m] of p.medios.entries()) {
    const [media] = await tx<{ id: string }[]>`
      insert into public.media (store_id, url, alt) values (${tienda.id}, ${m.url}, ${m.alt}) returning id`;
    await tx`insert into public.product_media (store_id, product_id, media_id, position)
      values (${tienda.id}, ${productoId}, ${media.id}, ${i})`;
    if (!mediaPorUrl.has(m.url)) mediaPorUrl.set(m.url, media.id);
  }
  // Imagen de cada variante: la misma URL en varias variantes comparte un solo `media`.
  for (const [i, v] of p.variantes.entries()) {
    const mediaId = v.imagen ? mediaPorUrl.get(v.imagen) : undefined;
    if (mediaId) await tx`update public.product_variants set media_id = ${mediaId} where id = ${idVariantes[i]}`;
  }

  if (soloCatalogo) return productoId;

  // Colecciones manuales (las automáticas las decide la regla).
  await tx`delete from public.collection_products where product_id = ${productoId} and source = 'manual'`;
  if (p.colecciones.length) {
    await tx`
      insert into public.collection_products (store_id, collection_id, product_id, source, position)
      select ${tienda.id}, c.id, ${productoId}, 'manual',
        coalesce((select max(position) + 1 from public.collection_products cp where cp.collection_id = c.id), 0)
      from public.collections c
      where c.id = any(${p.colecciones}::uuid[]) and c.store_id = ${tienda.id} and c.kind = 'manual'
      on conflict (collection_id, product_id) do nothing`;
  }

  await guardarValores(tx, tienda.id, "PRODUCT", productoId, p.metacampos);
  await tx`select public.recalcular_colecciones(${tienda.id})`;
  return productoId;
}
