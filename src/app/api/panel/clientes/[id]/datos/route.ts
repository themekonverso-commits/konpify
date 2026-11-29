import { z } from "zod";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

/**
 * GET /api/panel/clientes/{id}/datos — RGPD (derecho de acceso y portabilidad): todo lo
 * que la tienda guarda de un cliente, en JSON. Consulta como el usuario (RLS) y queda
 * registrado en audit_log.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("No encontrado.", { status: 404 });
  const tienda = await tiendaActiva();
  if (!tienda) return new Response("Primero crea una tienda.", { status: 400 });

  const datos = await comoUsuario(async (tx) => {
    const [cliente] = await tx`
      select first_name, last_name, email, phone, locale, note, tags, tax_exempt, tax_id,
        email_marketing_state, email_marketing_updated_at, sms_marketing_state, sms_marketing_updated_at,
        whatsapp_marketing_state, whatsapp_marketing_updated_at, orders_count, amount_spent_cents, created_at, updated_at
      from public.customers where id = ${id} and store_id = ${tienda.id}`;
    if (!cliente) return null;
    const direcciones = await tx`
      select first_name, last_name, company, address1, address2, city, province, zip, country_code, phone
      from public.customer_addresses where customer_id = ${id}`;
    const metacampos = await tx`select namespace, key, type, value from public.metafields where owner_type = 'CUSTOMER' and owner_id = ${id}`;
    const pedidos = await tx`
      select o.name, o.processed_at, o.currency, o.total_cents, o.financial_status, o.fulfillment_status, o.cancelled_at,
        o.email, o.phone, o.shipping_address, o.billing_address,
        (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'variant', l.variant_title, 'sku', l.sku,
           'quantity', l.quantity, 'unit_price_cents', l.unit_price_cents) order by l.position), '[]')
         from public.order_line_items l where l.order_id = o.id) as lineas
      from public.orders o where o.customer_id = ${id} order by o.processed_at`;
    await tx`select public.registrar_exportacion(${tienda.id}, 'customer_data', 1)`;
    return { exportado_el: new Date().toISOString(), tienda: tienda.name, cliente, direcciones, metacampos, pedidos };
  });
  if (!datos) return new Response("No encontrado.", { status: 404 });

  return new Response(JSON.stringify(datos, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="cliente-${id.slice(0, 8)}-datos.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
