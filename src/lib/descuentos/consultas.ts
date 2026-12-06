import "server-only";

import { comoUsuario } from "@/lib/db/sesion";
import type { DescuentoEntrada, EstadoDescuento, ParaResumen, Tipo } from "./esquemas";

export type FilaDescuento = ParaResumen & {
  id: string;
  title: string;
  method: "code" | "automatic";
  kind: Tipo;
  estado: EstadoDescuento;
  codigo: string | null;
  n_codigos: number;
  usage_count: number;
  starts_at: Date;
  ends_at: Date | null;
};

export type FiltrosDescuentos = { q: string; estado: EstadoDescuento | null; metodo: "code" | "automatic" | null };

export async function listarDescuentos(tienda: string, f: FiltrosDescuentos) {
  return comoUsuario(
    (tx) => tx<FilaDescuento[]>`
      select * from (
        select d.id, d.title, d.method, d.kind, privado.estado_descuento(d.starts_at, d.ends_at) as estado,
          (select c.code from public.discount_codes c where c.discount_id = d.id order by c.created_at, c.code limit 1) as codigo,
          (select count(*)::int from public.discount_codes c where c.discount_id = d.id) as n_codigos,
          d.usage_count, d.starts_at, d.ends_at, d.value_type, d.percentage_bp, d.amount_cents::int, d.applies_on_each_item,
          d.applies_to, (select count(*)::int from public.discount_targets t where t.discount_id = d.id and t.side = 'gets') as n_targets,
          d.min_subtotal_cents::int, d.min_quantity, d.buys_type, d.buys_quantity, d.buys_amount_cents::int, d.gets_quantity,
          d.gets_effect, d.gets_percentage_bp, d.gets_amount_cents::int, d.uses_per_order_limit, d.ship_all_countries,
          d.ship_countries, d.ship_max_rate_cents::int, d.eligibility,
          (select count(*)::int from public.discount_customers x where x.discount_id = d.id) as n_customers,
          d.usage_limit, d.once_per_customer, d.combines_product, d.combines_order, d.combines_shipping, d.created_at
        from public.discounts d
        where d.store_id = ${tienda}
          ${f.metodo ? tx`and d.method = ${f.metodo}` : tx``}
          ${f.q ? tx`and (d.title ilike ${"%" + f.q + "%"} or exists (select 1 from public.discount_codes c where c.discount_id = d.id and c.code ilike ${"%" + f.q + "%"}))` : tx``}
      ) x
      ${f.estado ? tx`where x.estado = ${f.estado}` : tx``}
      order by x.created_at desc limit 250`,
  );
}

/** Opciones de los selectores del editor (productos, colecciones y clientes de la tienda). */
export async function opcionesEditor(tienda: string) {
  return comoUsuario(async (tx) => ({
    productos: await tx<{ id: string; nombre: string; detalle: string | null }[]>`
      select p.id, p.title as nombre, nullif(p.vendor, '') as detalle from public.products p
      where p.store_id = ${tienda} and p.status <> 'archived' order by p.title limit 1000`,
    colecciones: await tx<{ id: string; nombre: string; detalle: string | null }[]>`
      select c.id, c.title as nombre,
        (select count(*)::int from public.collection_products cp where cp.collection_id = c.id) || ' productos' as detalle
      from public.collections c where c.store_id = ${tienda} order by c.title limit 1000`,
    clientes: await tx<{ id: string; nombre: string; detalle: string | null }[]>`
      select c.id, coalesce(nullif(btrim(c.first_name || ' ' || c.last_name), ''), c.email, c.phone, 'Sin nombre') as nombre, c.email as detalle
      from public.customers c where c.store_id = ${tienda} order by c.updated_at desc limit 1000`,
    tarifas: await tx<{ max: number | null }[]>`select max(price_cents)::int as max from public.shipping_rates where store_id = ${tienda}`,
  }));
}

/** Descuento listo para el editor, con sus códigos, objetivos, clientes y usos. */
export async function obtenerDescuento(tienda: string, id: string) {
  return comoUsuario(async (tx) => {
    const [d] = await tx<(Record<string, unknown> & { estado: EstadoDescuento })[]>`
      select d.*, privado.estado_descuento(d.starts_at, d.ends_at) as estado from public.discounts d
      where d.id = ${id} and d.store_id = ${tienda}`;
    if (!d) return null;
    const codigos = await tx<{ code: string; usage_count: number }[]>`
      select code, usage_count from public.discount_codes where discount_id = ${id} order by created_at, code`;
    const objetivos = await tx<{ side: string; product_id: string | null; collection_id: string | null }[]>`
      select side, product_id, collection_id from public.discount_targets where discount_id = ${id}`;
    const clientes = await tx<{ customer_id: string }[]>`select customer_id from public.discount_customers where discount_id = ${id}`;
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const entrada: DescuentoEntrada = {
      id,
      method: d.method as "code" | "automatic",
      kind: d.kind as Tipo,
      title: String(d.title ?? ""),
      codes: codigos.map((c) => c.code),
      value_type: (d.value_type as "percentage" | "fixed_amount" | null) ?? null,
      percentage_bp: num(d.percentage_bp),
      amount_cents: num(d.amount_cents),
      applies_on_each_item: Boolean(d.applies_on_each_item),
      applies_to: d.applies_to as "all" | "products" | "collections",
      targets: objetivos.filter((o) => o.side === "gets").map((o) => (o.product_id ?? o.collection_id) as string),
      min_subtotal_cents: num(d.min_subtotal_cents),
      min_quantity: num(d.min_quantity),
      buys_type: (d.buys_type as "quantity" | "amount" | null) ?? null,
      buys_quantity: num(d.buys_quantity),
      buys_amount_cents: num(d.buys_amount_cents),
      buys_applies_to: (d.buys_applies_to as "products" | "collections" | null) ?? null,
      buys_targets: objetivos.filter((o) => o.side === "buys").map((o) => (o.product_id ?? o.collection_id) as string),
      gets_quantity: num(d.gets_quantity),
      gets_effect: (d.gets_effect as "free" | "percentage" | "amount_each" | null) ?? null,
      gets_percentage_bp: num(d.gets_percentage_bp),
      gets_amount_cents: num(d.gets_amount_cents),
      uses_per_order_limit: num(d.uses_per_order_limit),
      ship_all_countries: Boolean(d.ship_all_countries),
      ship_countries: (d.ship_countries as string[]) ?? [],
      ship_max_rate_cents: num(d.ship_max_rate_cents),
      eligibility: d.eligibility as "all" | "customers",
      customers: clientes.map((c) => c.customer_id),
      usage_limit: num(d.usage_limit),
      once_per_customer: Boolean(d.once_per_customer),
      combines_product: Boolean(d.combines_product),
      combines_order: Boolean(d.combines_order),
      combines_shipping: Boolean(d.combines_shipping),
      starts_at: (d.starts_at as Date).toISOString(),
      ends_at: d.ends_at ? (d.ends_at as Date).toISOString() : null,
    };
    return { entrada, estado: d.estado, usos: Number(d.usage_count), codigos };
  });
}
