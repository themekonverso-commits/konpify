import { z } from "zod";

/** Tipos de descuento, en el orden en que se ofrecen al crear uno. */
export const TIPOS = {
  amount_products: { nombre: "Importe de descuento en productos", clase: "Descuento de producto", corto: "Importe en productos" },
  bxgy: { nombre: "Compra X y llévate Y", clase: "Descuento de producto", corto: "Compra X y llévate Y" },
  amount_order: { nombre: "Importe de descuento en el pedido", clase: "Descuento de pedido", corto: "Importe en el pedido" },
  free_shipping: { nombre: "Envío gratis", clase: "Descuento de envío", corto: "Envío gratis" },
} as const;
export type Tipo = keyof typeof TIPOS;
export const esTipo = (t: unknown): t is Tipo => typeof t === "string" && t in TIPOS;

export const ESTADOS = { active: "Activo", scheduled: "Programado", expired: "Caducado" } as const;
export type EstadoDescuento = keyof typeof ESTADOS;

const opcional = <T extends z.ZodType>(s: T) => s.nullable().optional();
const centimos = z.number().int().min(1).max(100_000_000_00);
const puntos = z.number().int().min(1).max(10000);

/**
 * Lo que manda el editor (importes ya en céntimos, porcentajes en puntos básicos).
 * La validación de fondo está en Postgres (CHECK y guardar_descuento); aquí se
 * rechaza pronto lo que no tiene forma y se dan mensajes claros.
 */
export const esquemaDescuento = z
  .object({
    id: opcional(z.uuid()),
    method: z.enum(["code", "automatic"]),
    kind: z.enum(["amount_products", "amount_order", "bxgy", "free_shipping"]),
    title: z.string().trim().max(255).default(""),
    codes: z.array(z.string().trim().regex(/^[A-Za-z0-9_-]{3,64}$/, { error: "Cada código: de 3 a 64 letras sin tilde, números, guion o guion bajo." })).max(250),
    value_type: opcional(z.enum(["percentage", "fixed_amount"])),
    percentage_bp: opcional(puntos),
    amount_cents: opcional(centimos),
    applies_on_each_item: z.boolean().default(false),
    applies_to: z.enum(["all", "products", "collections"]).default("all"),
    targets: z.array(z.uuid()).max(100).default([]),
    min_subtotal_cents: opcional(centimos),
    min_quantity: opcional(z.number().int().min(1).max(100000)),
    buys_type: opcional(z.enum(["quantity", "amount"])),
    buys_quantity: opcional(z.number().int().min(1).max(1000)),
    buys_amount_cents: opcional(centimos),
    buys_applies_to: opcional(z.enum(["products", "collections"])),
    buys_targets: z.array(z.uuid()).max(100).default([]),
    gets_quantity: opcional(z.number().int().min(1).max(1000)),
    gets_effect: opcional(z.enum(["free", "percentage", "amount_each"])),
    gets_percentage_bp: opcional(puntos),
    gets_amount_cents: opcional(centimos),
    uses_per_order_limit: opcional(z.number().int().min(1).max(1000)),
    ship_all_countries: z.boolean().default(true),
    ship_countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(250).default([]),
    ship_max_rate_cents: opcional(z.number().int().min(0).max(100_000_000_00)),
    eligibility: z.enum(["all", "customers"]).default("all"),
    customers: z.array(z.uuid()).max(100).default([]),
    usage_limit: opcional(z.number().int().min(1).max(10_000_000)),
    once_per_customer: z.boolean().default(false),
    combines_product: z.boolean().default(false),
    combines_order: z.boolean().default(false),
    combines_shipping: z.boolean().default(false),
    starts_at: z.iso.datetime({ offset: true }),
    ends_at: opcional(z.iso.datetime({ offset: true })),
  })
  .superRefine((d, ctx) => {
    const falta = (message: string) => ctx.addIssue({ code: "custom", message });
    if (d.method === "code" && d.codes.length === 0) falta("Escribe al menos un código.");
    if (d.method === "automatic" && !d.title) falta("Ponle un título: es lo que verá el cliente en el carrito.");
    if (d.kind === "amount_products" || d.kind === "amount_order") {
      if (d.value_type === "percentage" && !d.percentage_bp) falta("Escribe el porcentaje.");
      if (d.value_type === "fixed_amount" && !d.amount_cents) falta("Escribe el importe.");
      if (!d.value_type) falta("Elige porcentaje o importe fijo.");
    }
    if ((d.kind === "amount_products" || d.kind === "bxgy") && d.applies_to !== "all" && d.targets.length === 0)
      falta(d.kind === "bxgy" ? "Elige qué se lleva el cliente." : "Elige al menos un producto o una colección.");
    if (d.kind === "bxgy") {
      if (d.buys_targets.length === 0) falta("Elige qué tiene que comprar el cliente.");
      if (d.buys_type === "quantity" && !d.buys_quantity) falta("Escribe cuántos artículos tiene que comprar.");
      if (d.buys_type === "amount" && !d.buys_amount_cents) falta("Escribe el importe mínimo de compra.");
      if (!d.gets_quantity) falta("Escribe cuántos artículos se lleva.");
      if (d.gets_effect === "percentage" && !d.gets_percentage_bp) falta("Escribe el porcentaje de lo que se lleva.");
      if (d.gets_effect === "amount_each" && !d.gets_amount_cents) falta("Escribe el importe de descuento por artículo.");
    }
    if (d.kind === "free_shipping" && !d.ship_all_countries && d.ship_countries.length === 0) falta("Elige al menos un país.");
    if (d.eligibility === "customers" && d.customers.length === 0) falta("Elige al menos un cliente.");
    if (d.ends_at && new Date(d.ends_at) <= new Date(d.starts_at)) falta("La fecha de fin tiene que ser posterior a la de inicio.");
  });

export type DescuentoEntrada = z.input<typeof esquemaDescuento>;

/** Descuento nuevo de un tipo: código, sin mínimo, para todos, empieza ahora. */
export function descuentoVacio(kind: Tipo): DescuentoEntrada {
  return {
    method: "code",
    kind,
    title: "",
    codes: [],
    value_type: kind === "amount_products" || kind === "amount_order" ? "percentage" : null,
    applies_to: kind === "bxgy" ? "products" : "all",
    buys_type: kind === "bxgy" ? "quantity" : null,
    buys_applies_to: kind === "bxgy" ? "products" : null,
    gets_effect: kind === "bxgy" ? "free" : null,
    starts_at: new Date().toISOString(),
  };
}

/** Datos mínimos para escribir el resumen de un descuento. */
export type ParaResumen = {
  kind: Tipo;
  value_type?: string | null;
  percentage_bp?: number | null;
  amount_cents?: number | null;
  applies_on_each_item?: boolean;
  applies_to?: string;
  n_targets?: number;
  min_subtotal_cents?: number | null;
  min_quantity?: number | null;
  buys_type?: string | null;
  buys_quantity?: number | null;
  buys_amount_cents?: number | null;
  gets_quantity?: number | null;
  gets_effect?: string | null;
  gets_percentage_bp?: number | null;
  gets_amount_cents?: number | null;
  uses_per_order_limit?: number | null;
  ship_all_countries?: boolean;
  ship_countries?: string[];
  ship_max_rate_cents?: number | null;
  eligibility?: string;
  n_customers?: number;
  usage_limit?: number | null;
  once_per_customer?: boolean;
  combines_product?: boolean;
  combines_order?: boolean;
  combines_shipping?: boolean;
};

const pct = (bp: number) => `${(bp / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 })} %`;

/** Resumen en frases cortas, generado a partir de la configuración (como en el admin de referencia). */
export function resumenDescuento(d: ParaResumen, dinero: (c: number) => string): string[] {
  const frases: string[] = [];
  const destino =
    d.applies_to === "products"
      ? `${d.n_targets ?? 0} ${d.n_targets === 1 ? "producto" : "productos"}`
      : d.applies_to === "collections"
        ? `${d.n_targets ?? 0} ${d.n_targets === 1 ? "colección" : "colecciones"}`
        : "todos los productos";

  if (d.kind === "amount_products" || d.kind === "amount_order") {
    const valor = d.value_type === "percentage" ? pct(d.percentage_bp ?? 0) : dinero(d.amount_cents ?? 0);
    if (d.kind === "amount_order") frases.push(`${valor} de descuento en todo el pedido`);
    else frases.push(`${valor} de descuento en ${destino}${d.value_type === "fixed_amount" && d.applies_on_each_item ? ", en cada artículo" : ""}`);
  } else if (d.kind === "bxgy") {
    const compra = d.buys_type === "amount" ? `Gasta ${dinero(d.buys_amount_cents ?? 0)}` : `Compra ${d.buys_quantity ?? 0} ${d.buys_quantity === 1 ? "artículo" : "artículos"}`;
    const efecto =
      d.gets_effect === "free" ? "gratis" : d.gets_effect === "percentage" ? `con un ${pct(d.gets_percentage_bp ?? 0)} de descuento` : `con ${dinero(d.gets_amount_cents ?? 0)} de descuento cada uno`;
    frases.push(`${compra} y llévate ${d.gets_quantity ?? 0} ${d.gets_quantity === 1 ? "artículo" : "artículos"} ${efecto}`);
    if (d.uses_per_order_limit) frases.push(`Como máximo ${d.uses_per_order_limit} ${d.uses_per_order_limit === 1 ? "vez" : "veces"} por pedido`);
  } else {
    frases.push(d.ship_all_countries ? "Envío gratis a todos los países" : `Envío gratis a ${d.ship_countries?.length ?? 0} ${d.ship_countries?.length === 1 ? "país" : "países"}`);
    if (d.ship_max_rate_cents != null) frases.push(`Solo tarifas de hasta ${dinero(d.ship_max_rate_cents)}`);
  }

  if (d.min_subtotal_cents) frases.push(`Compra mínima de ${dinero(d.min_subtotal_cents)}`);
  else if (d.min_quantity) frases.push(`Mínimo de ${d.min_quantity} ${d.min_quantity === 1 ? "artículo" : "artículos"}`);
  else frases.push("Sin compra mínima");

  frases.push(d.eligibility === "customers" ? `Para ${d.n_customers ?? 0} ${d.n_customers === 1 ? "cliente" : "clientes"}` : "Para todos los clientes");
  if (d.usage_limit) frases.push(`Limitado a ${d.usage_limit.toLocaleString("es-ES")} ${d.usage_limit === 1 ? "uso" : "usos"} en total`);
  if (d.once_per_customer) frases.push("Un uso por cliente");

  const con = [d.combines_product && "productos", d.combines_order && "pedidos", d.combines_shipping && "envío"].filter(Boolean) as string[];
  frases.push(con.length ? `Se combina con descuentos de ${con.join(", ").replace(/, ([^,]*)$/, " y $1")}` : "No se combina con otros descuentos");
  return frases;
}

/** Código aleatorio fácil de dictar: sin 0/O ni 1/I/L. */
export function codigoAleatorio(longitud = 10): string {
  const alfabeto = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const valores = new Uint32Array(longitud);
  crypto.getRandomValues(valores);
  return Array.from(valores, (v) => alfabeto[v % alfabeto.length]).join("");
}
