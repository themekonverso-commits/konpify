import "server-only";

import { comoUsuario } from "@/lib/db/sesion";
import type { ColeccionEntrada, ColumnaRegla } from "./esquemas";
import { htmlATexto } from "./formato";

export type FilaColeccion = {
  id: string;
  title: string;
  kind: "manual" | "smart";
  productos: number;
  imagen: string | null;
  condiciones: number;
};

export async function listarColecciones(tienda: string) {
  return comoUsuario(
    (tx) => tx<FilaColeccion[]>`
      select c.id, c.title, c.kind,
        (select count(*)::int from public.collection_products cp where cp.collection_id = c.id) as productos,
        (select count(*)::int from public.collection_rules r where r.collection_id = c.id) as condiciones,
        m.url as imagen
      from public.collections c left join public.media m on m.id = c.image_media_id
      where c.store_id = ${tienda} order by c.title`,
  );
}

export type ProductoElegible = { id: string; title: string; status: string; imagen: string | null };

export async function productosElegibles(tienda: string) {
  return comoUsuario(
    (tx) => tx<ProductoElegible[]>`
      select p.id, p.title, p.status,
        (select m.url from public.product_media pm join public.media m on m.id = pm.media_id
          where pm.product_id = p.id order by pm.position limit 1) as imagen
      from public.products p where p.store_id = ${tienda} order by p.title limit 1000`,
  );
}

export async function obtenerColeccionParaEditar(
  tienda: string,
  id: string,
): Promise<{ entrada: ColeccionEntrada; porRegla: string[] } | null> {
  return comoUsuario(async (tx) => {
    const [c] = await tx<
      {
        id: string;
        title: string;
        description_html: string;
        kind: "manual" | "smart";
        rules_disjunctive: boolean;
        sort_order: ColeccionEntrada["orden"];
        handle: string;
        seo_title: string | null;
        seo_description: string | null;
        imagen: string | null;
      }[]
    >`select c.id, c.title, c.description_html, c.kind, c.rules_disjunctive, c.sort_order, c.handle,
        c.seo_title, c.seo_description, m.url as imagen
      from public.collections c left join public.media m on m.id = c.image_media_id
      where c.id = ${id} and c.store_id = ${tienda}`;
    if (!c) return null;

    const reglas = await tx<{ column: ColumnaRegla; relation: string; condition: string; metafield_definition_id: string | null }[]>`
      select "column", relation, condition, metafield_definition_id from public.collection_rules where collection_id = ${id} order by position`;
    const miembros = await tx<{ product_id: string; source: string }[]>`
      select product_id, source from public.collection_products where collection_id = ${id} order by position`;

    return {
      entrada: {
        id: c.id,
        titulo: c.title,
        descripcion: htmlATexto(c.description_html),
        tipo: c.kind,
        disyuntiva: c.rules_disjunctive,
        orden: c.sort_order,
        handle: c.handle,
        imagen: c.imagen ?? "",
        seoTitulo: c.seo_title ?? "",
        seoDescripcion: c.seo_description ?? "",
        reglas: reglas.map((r) => ({
          columna: r.column,
          relacion: r.relation,
          condicion: r.condition,
          ...(r.metafield_definition_id ? { definicion: r.metafield_definition_id } : {}),
        })),
        productos: miembros.filter((m) => m.source === "manual").map((m) => m.product_id),
      },
      porRegla: miembros.filter((m) => m.source === "rule").map((m) => m.product_id),
    };
  });
}

export type MetacampoCondicion = { id: string; name: string; type: string; owner_type: "PRODUCT" | "PRODUCTVARIANT" };

/** Definiciones que se pueden usar como condición de colección. */
export async function metacamposParaCondiciones(tienda: string) {
  return comoUsuario(
    (tx) => tx<MetacampoCondicion[]>`
      select id, name, type, owner_type from public.metafield_definitions
      where store_id = ${tienda} and use_as_collection_condition order by owner_type, name`,
  );
}
