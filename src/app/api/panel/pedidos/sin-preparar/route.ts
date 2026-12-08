import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

/**
 * GET /api/panel/pedidos/sin-preparar — cuántos pedidos de la tienda activa quedan por preparar
 * (el número junto a «Pedidos» en el menú): sin preparar o preparados a medias, sin cancelar y sin
 * archivar. Es la misma condición que el filtro «No preparados» de /pedidos: si cambia una, cambia la otra.
 */
export async function GET() {
  const tienda = await tiendaActiva();
  if (!tienda) return Response.json({ n: 0 }, { headers: { "Cache-Control": "no-store" } });
  const [{ n }] = await comoUsuario(
    (tx) => tx<{ n: number }[]>`
      select count(*)::int as n from public.orders o
      where o.store_id = ${tienda.id}
        and o.fulfillment_status in ('unfulfilled', 'partially_fulfilled') and o.cancelled_at is null and o.closed_at is null`,
  );
  return Response.json({ tienda: tienda.id, n }, { headers: { "Cache-Control": "no-store" } });
}
