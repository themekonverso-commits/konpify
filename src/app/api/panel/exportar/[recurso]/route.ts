import { aCsv, importeCsv } from "@/lib/csv";
import { comoUsuario } from "@/lib/db/sesion";
import { ESTADO_PAGO, ESTADO_PREPARACION, ORIGEN } from "@/lib/pedidos/estados";
import { tiendaActiva } from "@/lib/tiendas";

/**
 * GET /api/panel/exportar/{pedidos|clientes|productos} — CSV con la sesión del panel.
 * Consulta como el usuario (RLS) y deja constancia en audit_log (sin datos personales).
 */
const MAX_FILAS = 10_000;
const fecha = (d: Date | null, zona: string) => (d ? d.toLocaleString("sv-SE", { timeZone: zona }).slice(0, 16) : "");
const si = (v: boolean) => (v ? "Sí" : "No");

export async function GET(_req: Request, { params }: { params: Promise<{ recurso: string }> }) {
  const { recurso } = await params;
  if (!["pedidos", "clientes", "productos"].includes(recurso)) return new Response("No encontrado.", { status: 404 });
  const tienda = await tiendaActiva();
  if (!tienda) return new Response("Primero crea una tienda.", { status: 400 });
  const z = tienda.timezone;

  const { cabecera, filas, nombre } = await comoUsuario(async (tx) => {
    if (recurso === "pedidos") {
      const r = await tx<Record<string, never>[]>`
        select o.name, o.processed_at, o.email, o.currency, o.subtotal_cents, o.shipping_cents, o.tax_cents, o.total_cents,
          o.total_refunded_cents, o.financial_status, o.fulfillment_status, o.cancelled_at, o.closed_at, o.source_name, o.tags,
          o.shipping_address ->> 'country_code' as pais,
          coalesce(nullif(btrim(c.first_name || ' ' || c.last_name), ''), nullif(btrim(concat(o.shipping_address ->> 'first_name', ' ', o.shipping_address ->> 'last_name')), '')) as cliente,
          (select coalesce(sum(quantity), 0)::int from public.order_line_items l where l.order_id = o.id) as articulos
        from public.orders o left join public.customers c on c.id = o.customer_id
        where o.store_id = ${tienda.id} order by o.processed_at desc limit ${MAX_FILAS}`;
      await tx`select public.registrar_exportacion(${tienda.id}, 'orders', ${r.length})`;
      return {
        nombre: "pedidos",
        cabecera: ["Pedido", "Fecha", "Cliente", "Email", "Moneda", "Subtotal", "Envío", "Impuestos", "Total", "Reembolsado", "Estado del pago", "Preparación", "Cancelado", "Archivado", "Canal", "Artículos", "País de envío", "Etiquetas"],
        filas: r.map((o: Record<string, unknown>) => [
          o.name, fecha(o.processed_at as Date, z), o.cliente, o.email, o.currency,
          importeCsv(o.subtotal_cents as string), importeCsv(o.shipping_cents as string), importeCsv(o.tax_cents as string),
          importeCsv(o.total_cents as string), importeCsv(o.total_refunded_cents as string),
          ESTADO_PAGO[o.financial_status as string]?.texto ?? o.financial_status,
          ESTADO_PREPARACION[o.fulfillment_status as string]?.texto ?? o.fulfillment_status,
          si(o.cancelled_at !== null), si(o.closed_at !== null && o.cancelled_at === null),
          ORIGEN[o.source_name as string] ?? o.source_name, o.articulos, o.pais, o.tags,
        ]),
      };
    }
    if (recurso === "clientes") {
      const r = await tx<Record<string, unknown>[]>`
        select c.first_name, c.last_name, c.email, c.phone, c.email_marketing_state, c.sms_marketing_state, c.whatsapp_marketing_state,
          c.orders_count, c.amount_spent_cents, c.tags, c.created_at, a.city, a.country_code
        from public.customers c left join public.customer_addresses a on a.id = c.default_address_id
        where c.store_id = ${tienda.id} order by c.created_at desc limit ${MAX_FILAS}`;
      await tx`select public.registrar_exportacion(${tienda.id}, 'customers', ${r.length})`;
      const acepta = (v: unknown) => si(v === "subscribed");
      return {
        nombre: "clientes",
        cabecera: ["Nombre", "Apellido", "Email", "Teléfono", "Acepta email", "Acepta SMS", "Acepta WhatsApp", "Pedidos", `Gastado (${tienda.currency})`, "Ciudad", "País", "Etiquetas", "Cliente desde"],
        filas: r.map((c) => [
          c.first_name, c.last_name, c.email, c.phone, acepta(c.email_marketing_state), acepta(c.sms_marketing_state), acepta(c.whatsapp_marketing_state),
          c.orders_count, importeCsv(c.amount_spent_cents as string), c.city, c.country_code, c.tags, fecha(c.created_at as Date, z),
        ]),
      };
    }
    const r = await tx<Record<string, unknown>[]>`
      select p.handle, p.title, p.status, p.vendor, p.product_type, p.tags, p.tracks_inventory,
        nullif(v.title, 'Default Title') as variante, v.sku, v.barcode, v.price_cents, v.compare_at_cents,
        coalesce((select sum(l.available) from public.inventory_levels l where l.variant_id = v.id), 0)::int as existencias
      from public.products p join public.product_variants v on v.product_id = p.id
      where p.store_id = ${tienda.id} order by p.title, p.id, v.position limit ${MAX_FILAS}`;
    await tx`select public.registrar_exportacion(${tienda.id}, 'products', ${r.length})`;
    const estados: Record<string, string> = { active: "Activo", draft: "Borrador", archived: "Archivado", unlisted: "Oculto" };
    return {
      nombre: "productos",
      cabecera: ["Handle", "Título", "Estado", "Variante", "SKU", "Código de barras", `Precio (${tienda.currency})`, "Precio de comparación", "Existencias", "Proveedor", "Tipo", "Etiquetas"],
      filas: r.map((p) => [
        p.handle, p.title, estados[p.status as string] ?? p.status, p.variante, p.sku, p.barcode,
        importeCsv(p.price_cents as string), p.compare_at_cents === null ? "" : importeCsv(p.compare_at_cents as string),
        p.tracks_inventory ? p.existencias : "", p.vendor, p.product_type, p.tags,
      ]),
    };
  });

  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: z });
  return new Response(aCsv(cabecera, filas), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${tienda.slug}-${nombre}-${hoy}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
