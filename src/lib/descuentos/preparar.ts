import type { z } from "zod";
import type { esquemaDescuento } from "./esquemas";

type Validado = z.output<typeof esquemaDescuento>;

/**
 * Convierte un descuento ya validado en los argumentos de public.guardar_descuento.
 * Lo que no aplica al tipo se manda vacío: así nunca queda un valor viejo que choque con los CHECK.
 * Lo usan el panel y el MCP.
 */
export function prepararDescuento(d: Validado) {
  const { id, codes, targets, buys_targets, customers, ...resto } = d;
  const objetivos = [
    ...(d.kind === "free_shipping" || d.kind === "amount_order" || d.applies_to === "all"
      ? []
      : targets.map((t) => ({ side: "gets", [d.applies_to === "collections" ? "collection_id" : "product_id"]: t }))),
    ...(d.kind === "bxgy" ? buys_targets.map((t) => ({ side: "buys", [d.buys_applies_to === "collections" ? "collection_id" : "product_id"]: t })) : []),
  ];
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

  return {
    id: id ?? null,
    datos,
    objetivos,
    codigos: d.method === "code" ? codes : [],
    clientes: d.eligibility === "customers" ? customers : [],
  };
}
