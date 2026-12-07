import "server-only";

import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { comoServicio } from "@/lib/db/contextos";
import { telefonoE164 } from "./telefono";

const texto = (max: number, campo: string) =>
  z.string({ error: `Falta ${campo}.` }).trim().min(1, { error: `Falta ${campo}.` }).max(max, { error: `${campo} es demasiado largo.` });

export const esquemaPedidoContraEntrega = z.object({
  payment_method: z.literal("cash_on_delivery", { error: "payment_method tiene que ser «cash_on_delivery»." }),
  lines: z
    .array(z.object({ variant_id: z.uuid({ error: "variant_id tiene que ser un UUID." }), quantity: z.number().int().min(1).max(10000) }))
    .min(1, { error: "El pedido necesita al menos un producto." })
    .max(100, { error: "Máximo 100 líneas por pedido." }),
  country: z.string().regex(/^[A-Za-z]{2}$/, { error: "country tiene que ser un código ISO de 2 letras." }).optional(),
  shipping_rate_id: z.uuid({ error: "shipping_rate_id tiene que ser un UUID." }).nullable().optional(),
  discount_codes: z.array(z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, { error: "Código de descuento no válido." })).max(10).optional(),
  note: z.string().max(5000).optional(),
  custom_attributes: z.array(z.object({ key: z.string().min(1).max(100), value: z.string().max(1000) })).max(30).optional(),
  session_id: z.uuid().optional().describe("El session_id de POST /events, para atribuir la venta."),
  customer: z.object({
    name: texto(200, "customer.name"),
    phone: texto(30, "customer.phone"),
    email: z.email({ error: "customer.email no es válido." }).max(254).optional(),
  }),
  shipping_address: z
    .object({
      name: texto(200, "shipping_address.name"),
      address1: texto(255, "shipping_address.address1"),
      address2: z.string().trim().max(255).optional(),
      zip: texto(20, "shipping_address.zip"),
      city: texto(100, "shipping_address.city"),
      province: z.string().trim().max(100).optional(),
      country: z.string().regex(/^[A-Za-z]{2}$/, { error: "shipping_address.country tiene que ser un código ISO de 2 letras." }),
      phone: texto(30, "shipping_address.phone"),
    })
    .optional(),
});

export type EntradaPedidoContraEntrega = z.infer<typeof esquemaPedidoContraEntrega>;

type Pedido = {
  id: string;
  number: number;
  name: string;
  financial_status: string;
  payment_method: string | null;
  currency: string;
  subtotal_cents: number;
  discount_cents: number;
  shipping_cents: number;
  tax_cents: number;
  total_cents: number;
  taxes_included: boolean;
  discount_codes: string[];
  created_at: string;
};

async function leerPedido(tienda: string, id: string) {
  const [p] = await comoServicio((tx) => tx<Pedido[]>`
    select id, number, name, financial_status, payment_method, currency, subtotal_cents::int, discount_cents::int,
      shipping_cents::int, tax_cents::int, total_cents::int, taxes_included, discount_codes, created_at
    from public.orders where store_id = ${tienda} and id = ${id}`);
  return p;
}

async function pedidoPorClave(tienda: string, clave: string) {
  const [p] = await comoServicio((tx) => tx<{ id: string }[]>`
    select id from public.orders where store_id = ${tienda} and idempotency_key = ${clave}`);
  return p ? leerPedido(tienda, p.id) : null;
}

/**
 * Crea un pedido pendiente de pago, que se cobra en efectivo al entregarlo. Recalcula con la misma
 * función que el carrito y el checkout. Con la misma Idempotency-Key devuelve el pedido ya creado.
 */
export async function crearPedidoContraEntrega(
  tienda: string,
  e: EntradaPedidoContraEntrega,
  idempotencia: string | null,
): Promise<{ estado: number; pedido: Pedido }> {
  if (idempotencia) {
    const previo = await pedidoPorClave(tienda, idempotencia);
    if (previo) return { estado: 200, pedido: previo };
  }

  const pais = (e.shipping_address?.country ?? e.country)?.toUpperCase() ?? null;
  const telefono = telefonoE164(e.customer.phone, pais);
  if (!telefono) {
    throw new ErrorApi(422, "datos_no_validos", "customer.phone no es un teléfono válido: usa el prefijo internacional (+34 600 000 000).");
  }
  const telefonoEnvio = e.shipping_address ? telefonoE164(e.shipping_address.phone, pais) : null;
  if (e.shipping_address && !telefonoEnvio) {
    throw new ErrorApi(422, "datos_no_validos", "shipping_address.phone no es un teléfono válido: usa el prefijo internacional (+34 600 000 000).");
  }

  const codigos = [...new Set((e.discount_codes ?? []).map((c) => c.toUpperCase()))];
  let calculo: { requires_shipping: boolean; total_cents: number; discount_codes_rejected: { code: string; reason: string }[] };
  try {
    [{ r: calculo }] = await comoServicio(
      (tx) => tx<{ r: typeof calculo }[]>`
        select privado.calcular_checkout(${tienda}, ${JSON.stringify(e.lines)}::text::jsonb, ${e.shipping_rate_id ?? null}, ${pais},
          ${codigos}::text[], ${e.customer.email ?? null}) as r`,
    );
  } catch (error) {
    errorDeBase(error);
  }
  if (calculo.discount_codes_rejected.length > 0) {
    const r = calculo.discount_codes_rejected[0];
    throw new ErrorApi(422, "codigo_no_valido", `El código «${r.code}» no se puede usar: ${r.reason}`);
  }
  if (calculo.requires_shipping && (!e.shipping_rate_id || !e.shipping_address)) {
    throw new ErrorApi(422, "envio_requerido", "Este pedido necesita envío: manda shipping_address y shipping_rate_id (ver POST /cart).");
  }
  if (calculo.total_cents <= 0) throw new ErrorApi(422, "total_cero", "El total es 0: no hay nada que cobrar.");

  const entrada = {
    lines: e.lines,
    shipping_rate_id: e.shipping_rate_id ?? null,
    discount_codes: codigos,
    note: e.note ?? "",
    custom_attributes: e.custom_attributes ?? [],
    session_id: e.session_id ?? null,
    customer: { name: e.customer.name, phone: telefono, email: e.customer.email ?? null },
    shipping_address: e.shipping_address ? { ...e.shipping_address, country: pais, phone: telefonoEnvio } : null,
  };
  let id: string;
  try {
    [{ id }] = await comoServicio((tx) => tx<{ id: string }[]>`
      select privado.crear_pedido_contra_entrega(${tienda}, ${JSON.stringify(entrada)}::text::jsonb, ${idempotencia}) as id`);
  } catch (error) {
    // Dos peticiones a la vez con la misma clave: la segunda devuelve el pedido de la primera.
    if (idempotencia && (error as { code?: string })?.code === "23505") {
      const previo = await pedidoPorClave(tienda, idempotencia);
      if (previo) return { estado: 200, pedido: previo };
    }
    errorDeBase(error);
  }
  return { estado: 201, pedido: await leerPedido(tienda, id) };
}

function errorDeBase(error: unknown): never {
  const e = error as { code?: string; message?: string };
  if (e?.code === "P0001") throw new ErrorApi(422, "datos_no_validos", e.message ?? "Datos no válidos.");
  if (e?.code === "P0002") throw new ErrorApi(404, "no_encontrado", e.message ?? "No encontrado.");
  throw error;
}
