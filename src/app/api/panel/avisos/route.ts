import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

/**
 * GET /api/panel/avisos?desde=<ISO> — pedidos nuevos e incidencias de reparto de la tienda activa para el aviso con sonido.
 *
 * Solo los que entran solos (tienda web o API), no los creados a mano en el panel. Sin `desde`
 * devuelve solo la hora del servidor para empezar a contar desde ahí. Se repasan 30 s hacia atrás
 * por si un pedido se confirmó un instante después de otro posterior: el panel descarta los repetidos.
 */
export async function GET(req: Request) {
  const tienda = await tiendaActiva();
  if (!tienda) return Response.json({ error: "Primero crea una tienda." }, { status: 400 });

  const param = new URL(req.url).searchParams.get("desde");
  const desde = param ? new Date(param) : null;
  if (desde && Number.isNaN(desde.getTime())) return Response.json({ error: "desde no es una fecha válida." }, { status: 422 });

  const datos = await comoUsuario(async (tx) => {
    const [{ ahora }] = await tx<{ ahora: Date }[]>`select now() as ahora`;
    // Huella del sonido propio de la tienda (null = el de Konpify): el panel cambia de sonido al verla cambiar.
    const [s] = await tx<{ sha256: string }[]>`select sha256 from public.store_order_sounds where store_id = ${tienda.id}`;
    const sonido = s?.sha256 ?? null;
    if (!desde) return { ahora, sonido, pedidos: [], incidencias: [] };
    const pedidos = await tx<{ id: string; name: string; total_cents: string; currency: string; test: boolean; payment_method: string | null; cliente: string | null; creado: Date }[]>`
      select o.id, o.name, o.total_cents, o.currency, o.test, o.payment_method, o.created_at as creado,
             nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), '') as cliente
      from public.orders o
      left join public.customers c on c.id = o.customer_id
      where o.store_id = ${tienda.id} and o.source_name in ('web', 'api')
        and o.created_at > ${desde.toISOString()}::timestamptz - interval '30 seconds'
      order by o.created_at
      limit 20`;
    // Un repartidor rechaza el pedido o no puede entregarlo: sucesos críticos de reparto.
    const incidencias = await tx<{ id: string; kind: string; message: string; pedido: string; nombre: string }[]>`
      select e.id::text as id, e.kind, e.message, o.id as pedido, o.name as nombre
      from public.events e join public.orders o on o.id = e.subject_id
      where e.store_id = ${tienda.id} and e.subject_type = 'order' and e.critical
        and e.kind in ('delivery.rejected', 'delivery.failed')
        and e.created_at > ${desde.toISOString()}::timestamptz - interval '30 seconds'
      order by e.id
      limit 20`;
    return { ahora, sonido, pedidos, incidencias };
  });

  return Response.json(
    {
      tienda: tienda.id,
      ahora: datos.ahora,
      sonido: datos.sonido,
      pedidos: datos.pedidos.map((p) => ({
        id: p.id,
        nombre: p.name,
        total_cents: Number(p.total_cents),
        moneda: p.currency,
        prueba: p.test,
        metodo_pago: p.payment_method,
        cliente: p.cliente,
        creado: p.creado,
      })),
      incidencias: datos.incidencias.map((i) => ({ id: i.id, tipo: i.kind, mensaje: i.message, pedido: i.pedido, nombre: i.nombre })),
      locale: tienda.locale,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
