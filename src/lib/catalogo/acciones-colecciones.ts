"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { esColumnaMetacampo, esquemaColeccion, sinValor } from "./esquemas";
import { aHandle, textoAHtml } from "./formato";

export type EstadoColeccion = { error?: string; ok?: boolean };

export async function guardarColeccion(_prev: EstadoColeccion, form: FormData): Promise<EstadoColeccion> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };

  let crudo: unknown;
  try {
    crudo = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return { error: "No se pudieron leer los datos del formulario." };
  }
  const datos = esquemaColeccion.safeParse(crudo);
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const c = datos.data;

  let id: string;
  try {
    id = await comoUsuario(async (tx) => {
      // Handle único en la tienda.
      const raiz = aHandle(c.handle || c.titulo) || "coleccion";
      const usados = new Set(
        (
          await tx<{ handle: string }[]>`select handle from public.collections
            where store_id = ${tienda.id} and (handle = ${raiz} or handle like ${raiz + "-%"})
              and id is distinct from ${c.id ?? null}::uuid`
        ).map((r) => r.handle),
      );
      let handle = raiz;
      for (let n = 2; usados.has(handle); n++) handle = `${raiz}-${n}`;

      // Imagen: una fila en media por colección (se rehace al guardar).
      let imagenId: string | null = null;
      if (c.id) {
        await tx`delete from public.media where id = (select image_media_id from public.collections where id = ${c.id} and store_id = ${tienda.id})`;
      }
      if (c.imagen) {
        [{ id: imagenId }] = await tx<{ id: string }[]>`
          insert into public.media (store_id, url, alt) values (${tienda.id}, ${c.imagen}, ${c.titulo}) returning id`;
      }

      const valores = {
        title: c.titulo,
        handle,
        description_html: textoAHtml(c.descripcion),
        kind: c.tipo,
        rules_disjunctive: c.disyuntiva,
        sort_order: c.orden,
        image_media_id: imagenId,
        seo_title: c.seoTitulo || null,
        seo_description: c.seoDescripcion || null,
      };

      let coleccionId: string;
      if (c.id) {
        const [fila] = await tx<{ id: string }[]>`
          update public.collections set ${tx(valores)} where id = ${c.id} and store_id = ${tienda.id} returning id`;
        if (!fila) throw Object.assign(new Error("Colección no encontrada."), { code: "P0002" });
        coleccionId = fila.id;
      } else {
        [{ id: coleccionId }] = await tx<{ id: string }[]>`
          insert into public.collections ${tx({ ...valores, store_id: tienda.id })} returning id`;
      }

      await tx`delete from public.collection_rules where collection_id = ${coleccionId}`;
      await tx`delete from public.collection_products where collection_id = ${coleccionId} and source = 'manual'`;

      if (c.tipo === "smart") {
        for (const [i, r] of c.reglas.entries()) {
          if (esColumnaMetacampo(r.columna)) {
            // La definición tiene que ser de esta tienda, del dueño correcto y marcada como condición.
            const insertadas = await tx`
              insert into public.collection_rules (store_id, collection_id, "column", relation, condition, position, metafield_definition_id)
              select ${tienda.id}, ${coleccionId}, ${r.columna}, ${r.relacion}, ${r.condicion}, ${i}, d.id
              from public.metafield_definitions d
              where d.id = ${r.definicion!} and d.store_id = ${tienda.id} and d.use_as_collection_condition
                and d.owner_type = ${r.columna === "PRODUCT_METAFIELD_DEFINITION" ? "PRODUCT" : "PRODUCTVARIANT"}`;
            if (insertadas.count === 0) throw Object.assign(new Error("Ese metacampo ya no se puede usar como condición."), { code: "P0001" });
            continue;
          }
          await tx`insert into public.collection_rules (store_id, collection_id, "column", relation, condition, position)
            values (${tienda.id}, ${coleccionId}, ${r.columna}, ${r.relacion}, ${sinValor(r.relacion) ? "" : r.condicion}, ${i})`;
        }
      } else if (c.productos.length) {
        await tx`
          insert into public.collection_products (store_id, collection_id, product_id, source, position)
          select ${tienda.id}, ${coleccionId}, p.id, 'manual', array_position(${c.productos}::uuid[], p.id)
          from public.products p where p.id = any(${c.productos}::uuid[]) and p.store_id = ${tienda.id}`;
      }

      await tx`select public.recalcular_colecciones(${tienda.id})`;
      return coleccionId;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar la colección.") };
  }

  programarEntregaWebhooks();
  if (!c.id) redirect(`/productos/colecciones/${id}`);
  refresh();
  return { ok: true };
}

export async function eliminarColeccion(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Colección no encontrada." };
  try {
    await comoUsuario(async (tx) => {
      const [c] = await tx<{ image_media_id: string | null }[]>`
        delete from public.collections where id = ${id} and store_id = ${tienda.id} returning image_media_id`;
      if (!c) throw Object.assign(new Error("Colección no encontrada."), { code: "P0002" });
      if (c.image_media_id) await tx`delete from public.media where id = ${c.image_media_id}`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar la colección.") };
  }
  programarEntregaWebhooks();
  redirect("/productos/colecciones");
}
