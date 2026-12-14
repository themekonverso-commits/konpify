import type Stripe from "stripe";
import { z } from "zod";
import { comoServicio } from "@/lib/db/contextos";
import { completarSiPagado, proveedorDeTienda } from "@/lib/pagos/stripe";

/**
 * POST /api/stripe/webhook/{tienda} — avisos de la cuenta de Stripe de UNA tienda.
 * Firma obligatoria con el secreto de esa tienda, modo (prueba/real) igual al de la conexión y
 * cada evento procesado una sola vez (stripe_events). Responde 200 enseguida; si algo falla de
 * verdad, 500 para que Stripe reintente.
 */
export async function POST(req: Request, { params }: { params: Promise<{ tienda: string }> }) {
  const { tienda } = await params;
  if (!z.uuid().safeParse(tienda).success) return new Response("No encontrado", { status: 404 });
  const proveedor = await proveedorDeTienda(tienda);
  if (!proveedor?.webhookSecreto) return new Response("Pagos no configurados", { status: 404 });

  const cuerpo = await req.text();
  let evento: Stripe.Event;
  try {
    evento = await proveedor.stripe.webhooks.constructEventAsync(cuerpo, req.headers.get("stripe-signature") ?? "", proveedor.webhookSecreto, 300);
  } catch {
    return new Response("Firma no válida", { status: 400 });
  }
  if (evento.livemode !== (proveedor.modo === "live")) return new Response("Modo distinto al de la conexión", { status: 400 });

  const [nuevo] = await comoServicio((tx) => tx<{ event_id: string }[]>`
    insert into public.stripe_events (event_id, store_id, type) values (${evento.id}, ${tienda}, ${evento.type})
    on conflict (event_id) do nothing returning event_id`);
  if (!nuevo) return Response.json({ recibido: true, repetido: true });

  try {
    if (evento.type.startsWith("checkout.session.")) {
      const s = evento.data.object as Stripe.Checkout.Session;
      const checkout = s.metadata?.konpify_checkout_id;
      const [k] = checkout && z.uuid().safeParse(checkout).success
        ? await comoServicio((tx) => tx<{ id: string }[]>`select id from public.checkouts where id = ${checkout} and store_id = ${tienda}`)
        : [];
      if (k) {
        if (evento.type === "checkout.session.completed" || evento.type === "checkout.session.async_payment_succeeded") {
          await completarSiPagado(k.id, s, proveedor.stripe);
        } else if (evento.type === "checkout.session.expired") {
          await comoServicio((tx) => tx`update public.checkouts set status = 'expired' where id = ${k.id} and status = 'open'`);
        } else if (evento.type === "checkout.session.async_payment_failed") {
          await comoServicio((tx) => tx`update public.checkouts set status = 'failed', error = 'El pago diferido falló.' where id = ${k.id} and status = 'open'`);
        }
      }
    }
    return Response.json({ recibido: true });
  } catch (error) {
    // Se borra la marca para que el reintento de Stripe vuelva a procesarlo.
    await comoServicio((tx) => tx`delete from public.stripe_events where event_id = ${evento.id}`).catch(() => null);
    console.error("[stripe] webhook", evento.type, error instanceof Error ? error.message : error);
    return new Response("Error", { status: 500 });
  }
}
