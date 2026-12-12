import "server-only";
import { ErrorApi } from "@/lib/api/http";
import { comoServicio } from "@/lib/db/contextos";

/**
 * Datos de un pedido para la página de seguimiento de la tienda (GET /orders/{id}, clave de servidor).
 * Solo lo que el cliente necesita ver: estado de entrega y pago, artículos y totales. Sin email ni notas
 * internas, comentarios o etiquetas. La tienda decide qué enseña y a quién (enlace firmado, por ejemplo).
 */
export async function pedidoParaSeguimiento(tienda: string, id: string) {
  return comoServicio(async (tx) => {
    const [o] = await tx<{
      id: string; number: number; name: string; processed_at: Date; currency: string; phone: string | null;
      shipping_address: Record<string, string> | null; subtotal_cents: string; shipping_cents: string; tax_cents: string;
      total_cents: string; total_received_cents: string; total_refunded_cents: string; financial_status: string;
      payment_method: string | null; fulfillment_status: string; delivery_status: string | null; preparing_at: Date | null;
      ready_at: Date | null; on_the_way_at: Date | null; delivered_at: Date | null; cancelled_at: Date | null;
      custom_attributes: { key: string; value: string }[];
    }[]>`
      select id, number, name, processed_at, currency, phone, shipping_address, subtotal_cents, shipping_cents, tax_cents,
        total_cents, total_received_cents, total_refunded_cents, financial_status, payment_method, fulfillment_status,
        delivery_status, preparing_at, ready_at, on_the_way_at, delivered_at, cancelled_at, custom_attributes
      from public.orders where id = ${id} and store_id = ${tienda}`;
    if (!o) throw new ErrorApi(404, "no_encontrado", "Pedido no encontrado.");
    const lineas = await tx<{ title: string; variant_title: string | null; sku: string | null; quantity: number; unit_price_cents: string; image_url: string | null }[]>`
      select title, variant_title, sku, quantity, unit_price_cents, image_url
      from public.order_line_items where order_id = ${id} order by position`;
    const [envio] = await tx<{ title: string; price_cents: string }[]>`
      select title, price_cents from public.order_shipping_lines where order_id = ${id} limit 1`;
    const [desc] = await tx<{ total: string | null }[]>`
      select sum(amount_cents)::text as total from public.order_discount_applications where order_id = ${id}`;
    const d = o.shipping_address;
    return {
      order: {
        id: o.id,
        number: o.number,
        name: o.name,
        created_at: o.processed_at,
        currency: o.currency,
        phone: o.phone,
        shipping_address: d
          ? { first_name: d.first_name ?? null, last_name: d.last_name ?? null, address1: d.address1 ?? null, address2: d.address2 ?? null, zip: d.zip ?? null, city: d.city ?? null, country_code: d.country_code ?? null }
          : null,
        shipping_title: envio?.title ?? null,
        subtotal_cents: Number(o.subtotal_cents),
        discount_cents: Number(desc?.total ?? 0),
        shipping_cents: Number(o.shipping_cents),
        tax_cents: Number(o.tax_cents),
        total_cents: Number(o.total_cents),
        total_received_cents: Number(o.total_received_cents),
        total_refunded_cents: Number(o.total_refunded_cents),
        financial_status: o.financial_status,
        payment_method: o.payment_method,
        fulfillment_status: o.fulfillment_status,
        cancelled: o.cancelled_at !== null,
        cancelled_at: o.cancelled_at,
        // null = recibido (aún sin empezar). Un pedido preparado sin estado de entrega cuenta como «listo».
        delivery_status: o.delivery_status ?? (o.fulfillment_status === "fulfilled" ? "ready" : null),
        delivery_times: { preparing: o.preparing_at, ready: o.ready_at, on_the_way: o.on_the_way_at, delivered: o.delivered_at },
        custom_attributes: o.custom_attributes,
        line_items: lineas.map((l) => ({
          title: l.title,
          variant_title: l.variant_title,
          sku: l.sku,
          quantity: l.quantity,
          unit_price_cents: Number(l.unit_price_cents),
          image_url: l.image_url,
        })),
      },
    };
  });
}
