"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { escribirProducto } from "./escribir-producto";
import { esquemaProducto } from "./esquemas";

export type EstadoGuardado = { error?: string; ok?: boolean; id?: string };

export async function guardarProducto(_prev: EstadoGuardado, form: FormData): Promise<EstadoGuardado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };

  let crudo: unknown;
  try {
    crudo = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return { error: "No se pudieron leer los datos del formulario." };
  }
  const datos = esquemaProducto.safeParse(crudo);
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const p = datos.data;

  let id: string;
  try {
    id = await comoUsuario((tx) => escribirProducto(tx, tienda, p));
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar el producto.") };
  }

  programarEntregaWebhooks();
  if (!p.id) redirect(`/productos/${id}`);
  refresh();
  return { ok: true, id };
}

export async function eliminarProducto(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Producto no encontrado." };
  try {
    await comoUsuario(async (tx) => {
      await tx`delete from public.media where id in (select media_id from public.product_media where product_id = ${id})`;
      const borrado = await tx`delete from public.products where id = ${id} and store_id = ${tienda.id}`;
      if (borrado.count === 0) throw Object.assign(new Error("Producto no encontrado."), { code: "P0002" });
      await tx`select public.recalcular_colecciones(${tienda.id})`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar el producto.") };
  }
  programarEntregaWebhooks();
  redirect("/productos");
}

export async function ajustarExistencias(variante: string, cantidad: number): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (!z.uuid().safeParse(variante).success || !Number.isInteger(cantidad) || Math.abs(cantidad) > 100_000_000) {
    return { error: "Cantidad no válida." };
  }
  try {
    await comoUsuario(async (tx) => {
      const [ubicacion] = await tx<{ id: string }[]>`
        select id from public.inventory_locations where store_id = ${tienda.id} order by created_at limit 1`;
      await tx`select public.ajustar_inventario(${variante}, ${ubicacion.id}, ${cantidad}, 'manual')`;
      await tx`select public.recalcular_colecciones(${tienda.id})`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo ajustar la cantidad.") };
  }
  programarEntregaWebhooks();
  refresh();
  return {};
}

/** Varias variantes a la vez (desplegable del inventario), en una sola transacción. */
export async function ajustarExistenciasLote(cambios: { variante: string; cantidad: number }[]): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const valido = z
    .array(z.object({ variante: z.uuid(), cantidad: z.number().int().min(-100_000_000).max(100_000_000) }))
    .min(1)
    .max(100)
    .safeParse(cambios);
  if (!valido.success) return { error: "Cantidad no válida." };
  try {
    await comoUsuario(async (tx) => {
      const [ubicacion] = await tx<{ id: string }[]>`
        select id from public.inventory_locations where store_id = ${tienda.id} order by created_at limit 1`;
      for (const c of valido.data) {
        await tx`select public.ajustar_inventario(${c.variante}, ${ubicacion.id}, ${c.cantidad}, 'manual')`;
      }
      await tx`select public.recalcular_colecciones(${tienda.id})`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo ajustar la cantidad.") };
  }
  programarEntregaWebhooks();
  refresh();
  return {};
}

export async function cambiarEstadoProductos(ids: string[], estado: "active" | "draft" | "archived"): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (!z.array(z.uuid()).max(250).safeParse(ids).success || !["active", "draft", "archived"].includes(estado)) {
    return { error: "Selección no válida." };
  }
  try {
    await comoUsuario(async (tx) => {
      await tx`update public.products set status = ${estado} where id = any(${ids}::uuid[]) and store_id = ${tienda.id}`;
      await tx`select public.recalcular_colecciones(${tienda.id})`;
    });
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  programarEntregaWebhooks();
  refresh();
  return {};
}
