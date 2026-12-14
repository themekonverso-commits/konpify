import "server-only";

import type Stripe from "stripe";
import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { comoServicio } from "@/lib/db/contextos";
import { esquemaClienteApi, esquemaDireccionApi, normalizarCliente } from "@/lib/pedidos/datos-cliente";
import { mensajeStripe, proveedorDeTienda, sincronizarCheckout } from "./stripe";

export const esquemaCheckout = z.object({
  lines: z
    .array(z.object({ variant_id: z.uuid({ error: "variant_id tiene que ser un UUID." }), quantity: z.number().int().min(1).max(10000) }))
    .min(1, { error: "El checkout necesita al menos un producto." })
    .max(100, { error: "Máximo 100 líneas por checkout." }),
  email: z.email({ error: "El email no es válido." }).max(255).optional(),
  country: z.string().regex(/^[A-Za-z]{2}$/, { error: "country tiene que ser un código ISO de 2 letras." }).optional(),
  shipping_rate_id: z.uuid({ error: "shipping_rate_id tiene que ser un UUID." }).nullable().optional(),
  discount_codes: z.array(z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, { error: "Código de descuento no válido." })).max(10).optional(),
  note: z.string().max(5000).optional(),
  custom_attributes: z.array(z.object({ key: z.string().min(1).max(100), value: z.string().max(1000) })).max(30).optional(),
  session_id: z.uuid().optional().describe("El session_id de POST /events, para atribuir la venta."),
  customer: esquemaClienteApi.optional().describe("Nombre y teléfono (y email) del cliente: se guardan en el pedido y en el cliente."),
  shipping_address: esquemaDireccionApi.optional().describe("Si la tienda ya la pidió, Stripe no la vuelve a pedir."),
  success_url: z.url({ error: "success_url no es una URL válida." }).max(2000),
  cancel_url: z.url({ error: "cancel_url no es una URL válida." }).max(2000),
});

export type EntradaCheckout = z.infer<typeof esquemaCheckout>;

type Calculo = {
  currency: string;
  taxes_included: boolean;
  lines: { title: string; variant_title: string | null; image_url: string | null; quantity: number; unit_price_cents: number }[];
  subtotal_cents: number;
  discount_cents: number;
  shipping_discount_cents: number;
  shipping_cents: number;
  shipping_title: string | null;
  tax_cents: number;
  tax_lines: { title: string; rate: number }[];
  total_cents: number;
  requires_shipping: boolean;
  discount_codes: string[];
  discount_codes_rejected: { code: string; reason: string }[];
  warning: string | null;
};

/** Las URLs de vuelta tienen que ser de la tienda: https y, si los hay, de sus orígenes permitidos. */
function comprobarUrl(url: string, origenes: string[], campo: string) {
  const u = new URL(url);
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new ErrorApi(422, "datos_no_validos", `${campo} tiene que ser https.`);
  if (origenes.length > 0 && !origenes.includes(u.origin) && !local) {
    throw new ErrorApi(422, "datos_no_validos", `${campo} no es de un origen permitido de la tienda (Configuración › General).`);
  }
}

function errorDeBase(error: unknown): never {
  const e = error as { code?: string; message?: string };
  if (e?.code === "P0001") throw new ErrorApi(422, "datos_no_validos", e.message ?? "Datos no válidos.");
  if (e?.code === "P0002") throw new ErrorApi(404, "no_encontrado", e.message ?? "No encontrado.");
  throw error;
}

/** Crea un checkout: recalcula, guarda la foto y crea la sesión de Stripe con la cuenta de la tienda. */
export async function crearCheckout(tienda: string, e: EntradaCheckout, idempotencia: string | null) {
  const [s] = await comoServicio((tx) => tx<{ currency: string; locale: string; allowed_origins: string[] }[]>`
    select currency, locale, allowed_origins from public.stores where id = ${tienda}`);
  comprobarUrl(e.success_url, s.allowed_origins, "success_url");
  comprobarUrl(e.cancel_url, s.allowed_origins, "cancel_url");

  const proveedor = await proveedorDeTienda(tienda);
  if (!proveedor) throw new ErrorApi(409, "pagos_no_configurados", "La tienda no ha conectado Stripe (Configuración › Pagos).");

  // Reintento con la misma Idempotency-Key: el mismo checkout, sin cobrar dos veces.
  if (idempotencia) {
    const [previo] = await comoServicio((tx) => tx<{ id: string; stripe_session_id: string | null }[]>`
      select id, stripe_session_id from public.checkouts where store_id = ${tienda} and idempotency_key = ${idempotencia}`);
    if (previo?.stripe_session_id) {
      const ses = await proveedor.stripe.checkout.sessions.retrieve(previo.stripe_session_id);
      return respuesta(previo.id, ses, null);
    }
  }

  const codigos = [...new Set((e.discount_codes ?? []).map((c) => c.toUpperCase()))];
  const pais = (e.shipping_address?.country ?? e.country)?.toUpperCase() ?? null;
  const datos = normalizarCliente(e.customer, e.shipping_address, pais);
  const email = e.email ?? datos.customer?.email ?? null;
  let calculo: Calculo;
  try {
    [{ r: calculo }] = await comoServicio(
      (tx) => tx<{ r: Calculo }[]>`
        select privado.calcular_checkout(${tienda}, ${JSON.stringify(e.lines)}::text::jsonb, ${e.shipping_rate_id ?? null}, ${pais},
          ${codigos}::text[], ${email}) as r`,
    );
  } catch (error) {
    errorDeBase(error);
  }
  if (calculo.discount_codes_rejected.length > 0) {
    const r = calculo.discount_codes_rejected[0];
    throw new ErrorApi(422, "codigo_no_valido", `El código «${r.code}» no se puede usar: ${r.reason}`);
  }
  if (calculo.requires_shipping && (!e.shipping_rate_id || !pais)) {
    throw new ErrorApi(422, "envio_requerido", "Este carrito necesita envío: manda country y shipping_rate_id (ver POST /cart).");
  }
  if (calculo.total_cents <= 0) throw new ErrorApi(422, "total_cero", "El total es 0: no hay nada que cobrar.");

  const [{ id }] = await comoServicio(
    (tx) => tx<{ id: string }[]>`
      insert into public.checkouts (store_id, mode, lines, discount_codes, shipping_rate_id, country, email, note, custom_attributes,
        storefront_session_id, currency, expected_total_cents, calculation, idempotency_key, customer, shipping_address)
      values (${tienda}, ${proveedor.modo}, ${JSON.stringify(e.lines)}::text::jsonb, ${calculo.discount_codes}::text[], ${e.shipping_rate_id ?? null},
        ${pais}, ${email}, ${e.note ?? ""}, ${JSON.stringify(e.custom_attributes ?? [])}::text::jsonb, ${e.session_id ?? null},
        ${calculo.currency}, ${calculo.total_cents}, ${JSON.stringify(calculo)}::text::jsonb, ${idempotencia},
        ${datos.customer ? JSON.stringify(datos.customer) : null}::text::jsonb, ${datos.shipping_address ? JSON.stringify(datos.shipping_address) : null}::text::jsonb)
      returning id`,
  );

  try {
    const moneda = calculo.currency.toLowerCase();
    const lineas: Stripe.Checkout.SessionCreateParams.LineItem[] = calculo.lines.map((l) => ({
      quantity: l.quantity,
      price_data: {
        currency: moneda,
        unit_amount: l.unit_price_cents,
        product_data: {
          name: (l.variant_title ? `${l.title} · ${l.variant_title}` : l.title).slice(0, 250),
          ...(l.image_url?.startsWith("https://") ? { images: [l.image_url] } : {}),
        },
      },
    }));
    // Con la dirección de la tienda, Stripe no pide ninguna: el envío va como una línea más del pago.
    const envioNeto = calculo.shipping_cents - calculo.shipping_discount_cents;
    if (calculo.requires_shipping && datos.shipping_address && envioNeto > 0) {
      lineas.push({ quantity: 1, price_data: { currency: moneda, unit_amount: envioNeto, product_data: { name: (calculo.shipping_title ?? "Envío").slice(0, 250) } } });
    }
    if (!calculo.taxes_included && calculo.tax_cents > 0) {
      const t = calculo.tax_lines[0];
      lineas.push({
        quantity: 1,
        price_data: { currency: moneda, unit_amount: calculo.tax_cents, product_data: { name: t ? `${t.title} ${(t.rate * 100).toLocaleString("es-ES")} %` : "Impuestos" } },
      });
    }
    // Descuentos de producto y de pedido: un cupón de un solo uso por el importe exacto que calculó Konpify.
    const descuentoArticulos = calculo.discount_cents - calculo.shipping_discount_cents;
    let cupon: string | undefined;
    if (descuentoArticulos > 0) {
      const c = await proveedor.stripe.coupons.create(
        {
          amount_off: descuentoArticulos,
          currency: moneda,
          duration: "once",
          max_redemptions: 1,
          name: (calculo.discount_codes.length ? calculo.discount_codes.join(", ") : "Descuento").slice(0, 40),
          metadata: { konpify_checkout_id: id },
        },
        { idempotencyKey: `konpify-cupon-${id}` },
      );
      cupon = c.id;
    }
    const caduca = Math.floor(Date.now() / 1000) + 31 * 60;
    const sesion = await proveedor.stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: lineas,
        // Sin descuento de Konpify, el cliente puede escribir un código promocional de Stripe (Stripe no
        // deja las dos cosas a la vez). Lo que descuente se apunta en el pedido al pagar.
        ...(cupon ? { discounts: [{ coupon: cupon }] } : { allow_promotion_codes: true }),
        ...(calculo.requires_shipping && !datos.shipping_address
          ? {
              shipping_address_collection: { allowed_countries: [pais as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry] },
              shipping_options: [
                {
                  shipping_rate_data: {
                    type: "fixed_amount",
                    display_name: (calculo.shipping_title ?? "Envío").slice(0, 100),
                    fixed_amount: { amount: calculo.shipping_cents - calculo.shipping_discount_cents, currency: moneda },
                  },
                },
              ],
            }
          : {}),
        ...(email ? { customer_email: email } : {}),
        client_reference_id: id,
        metadata: { konpify_checkout_id: id, konpify_store_id: tienda },
        payment_intent_data: { metadata: { konpify_checkout_id: id, konpify_store_id: tienda } },
        locale: s.locale.startsWith("es") ? "es" : "auto",
        expires_at: caduca,
        success_url: e.success_url.replaceAll("{CHECKOUT_ID}", id),
        cancel_url: e.cancel_url.replaceAll("{CHECKOUT_ID}", id),
      },
      { idempotencyKey: `konpify-checkout-${id}` },
    );
    if (sesion.amount_total !== calculo.total_cents) {
      // No debería pasar: si pasa, mejor no cobrar un importe distinto del que se enseñó.
      await proveedor.stripe.checkout.sessions.expire(sesion.id).catch(() => null);
      throw new Error(`Total distinto: Stripe ${sesion.amount_total} y Konpify ${calculo.total_cents}.`);
    }
    await comoServicio((tx) => tx`update public.checkouts set stripe_session_id = ${sesion.id} where id = ${id}`);
    return respuesta(id, sesion, calculo);
  } catch (error) {
    await comoServicio((tx) => tx`update public.checkouts set status = 'failed', error = ${error instanceof Error ? error.message.slice(0, 500) : "Error"} where id = ${id}`);
    if (error instanceof ErrorApi) throw error;
    throw new ErrorApi(502, "error_stripe", mensajeStripe(error, "No se pudo crear el pago en Stripe."));
  }
}

function respuesta(id: string, s: Stripe.Checkout.Session, calculo: Calculo | null) {
  return {
    checkout: {
      id,
      status: s.status === "complete" ? "completed" : s.status === "expired" ? "expired" : "open",
      url: s.url,
      expires_at: new Date(s.expires_at * 1000).toISOString(),
      currency: s.currency?.toUpperCase(),
      total_cents: s.amount_total,
      ...(calculo ? { discount_cents: calculo.discount_cents, discount_codes: calculo.discount_codes } : {}),
    },
  };
}

/** Estado de un checkout. Si sigue abierto, lo comprueba antes en Stripe (no se fía del navegador). */
export async function estadoCheckout(tienda: string, id: string) {
  await sincronizarCheckout(tienda, id).catch((error) => console.error("[checkouts] sincronizar", error instanceof Error ? error.message : error));
  const [k] = await comoServicio((tx) => tx<{ id: string; status: string; currency: string; expected_total_cents: string; amount_paid_cents: string | null; order_id: string | null; created_at: Date; completed_at: Date | null }[]>`
    select id, status, currency, expected_total_cents, amount_paid_cents, order_id, created_at, completed_at
    from public.checkouts where id = ${id} and store_id = ${tienda}`);
  if (!k) throw new ErrorApi(404, "no_encontrado", "Checkout no encontrado.");
  const [o] = k.order_id
    ? await comoServicio((tx) => tx<{ id: string; name: string; total_cents: string; financial_status: string }[]>`
        select id, name, total_cents, financial_status from public.orders where id = ${k.order_id}`)
    : [];
  return {
    checkout: {
      id: k.id,
      // «needs_review» y «failed» se ven como «processing»: el pago existe y la tienda lo está revisando.
      status: k.status === "needs_review" ? "processing" : k.status,
      currency: k.currency,
      total_cents: Number(k.expected_total_cents),
      amount_paid_cents: k.amount_paid_cents === null ? null : Number(k.amount_paid_cents),
      created_at: k.created_at,
      completed_at: k.completed_at,
      order: o ? { id: o.id, name: o.name, total_cents: Number(o.total_cents), financial_status: o.financial_status } : null,
    },
  };
}
