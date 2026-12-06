"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { esquemaDescuento, type DescuentoEntrada } from "./esquemas";

/** Crea o actualiza un descuento. Devuelve el id para que el editor navegue a él. */
export async function guardarDescuento(entrada: DescuentoEntrada): Promise<{ error?: string; id?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const r = esquemaDescuento.safeParse(entrada);
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Revisa los datos." };
  const d = r.data;

  const { id, codes, targets, buys_targets, customers, ...resto } = d;
  const objetivos = [
    ...(d.kind === "free_shipping" || d.kind === "amount_order" || d.applies_to === "all"
      ? []
      : targets.map((t) => ({ side: "gets", [d.applies_to === "collections" ? "collection_id" : "product_id"]: t }))),
    ...(d.kind === "bxgy" ? buys_targets.map((t) => ({ side: "buys", [d.buys_applies_to === "collections" ? "collection_id" : "product_id"]: t })) : []),
  ];
  // Lo que no aplica al tipo se manda vacío: así nunca queda un valor viejo que choque con los CHECK.
  const datos = {
    ...resto,
    applies_to: d.kind === "amount_order" || d.kind === "free_shipping" ? "all" : d.applies_to,
    value_type: d.kind === "amount_products" || d.kind === "amount_order" ? d.value_type : null,
    percentage_bp: d.value_type === "percentage" && (d.kind === "amount_products" || d.kind === "amount_order") ? d.percentage_bp : null,
    amount_cents: d.value_type === "fixed_amount" && (d.kind === "amount_products" || d.kind === "amount_order") ? d.amount_cents : null,
    applies_on_each_item: d.kind === "amount_products" && d.value_type === "fixed_amount" && d.applies_on_each_item,
    min_subtotal_cents: d.kind === "bxgy" ? null : d.min_subtotal_cents,
    min_quantity: d.kind === "bxgy" ? null : d.min_quantity,
    ...(d.kind === "bxgy"
      ? {
          buys_quantity: d.buys_type === "quantity" ? d.buys_quantity : null,
          buys_amount_cents: d.buys_type === "amount" ? d.buys_amount_cents : null,
          gets_percentage_bp: d.gets_effect === "percentage" ? d.gets_percentage_bp : null,
          gets_amount_cents: d.gets_effect === "amount_each" ? d.gets_amount_cents : null,
        }
      : { buys_type: null, buys_quantity: null, buys_amount_cents: null, buys_applies_to: null, gets_quantity: null, gets_effect: null, gets_percentage_bp: null, gets_amount_cents: null, uses_per_order_limit: null }),
    ...(d.kind === "free_shipping" ? {} : { ship_all_countries: true, ship_countries: [], ship_max_rate_cents: null }),
    usage_limit: d.method === "code" ? d.usage_limit : null,
    once_per_customer: d.method === "code" && d.once_per_customer,
  };

  try {
    const [{ id: guardado }] = await comoUsuario(
      (tx) => tx<{ id: string }[]>`
        select public.guardar_descuento(${tienda.id}, ${id ?? null}, ${JSON.stringify(datos)}::text::jsonb,
          ${d.method === "code" ? codes : []}::text[], ${JSON.stringify(objetivos)}::text::jsonb,
          ${d.eligibility === "customers" ? customers : []}::uuid[]) as id`,
    );
    refresh();
    return { id: guardado };
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar el descuento.") };
  }
}

const esquemaAccion = z.object({ ids: z.array(z.uuid()).min(1).max(250), accion: z.enum(["activar", "desactivar", "borrar"]) });

/** Activar, desactivar o borrar varios descuentos a la vez. */
export async function cambiarDescuentos(ids: string[], accion: "activar" | "desactivar" | "borrar"): Promise<{ error?: string; n?: number }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const r = esquemaAccion.safeParse({ ids, accion });
  if (!r.success) return { error: "Selección no válida." };
  try {
    const [{ n }] = await comoUsuario(
      (tx) => tx<{ n: number }[]>`select public.cambiar_descuentos(${tienda.id}, ${r.data.ids}::uuid[], ${r.data.accion}) as n`,
    );
    refresh();
    return { n };
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo aplicar la acción.") };
  }
}
