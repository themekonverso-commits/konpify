import { timingSafeEqual } from "node:crypto";
import { sincronizarPendientes } from "@/lib/pagos/stripe";
import { entregarPendientes } from "@/lib/webhooks/entregar";

/**
 * POST /api/interno/webhooks — entrega los avisos pendientes (reintentos).
 * Para una tarea programada con `Authorization: Bearer <CRON_SECRET>`.
 * Vercel Cron llama con GET (ver vercel.json); el resto, con POST.
 */
export async function POST(req: Request) {
  const esperado = process.env.CRON_SECRET;
  const recibido = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const ok =
    Boolean(esperado) &&
    recibido.length === esperado!.length &&
    timingSafeEqual(Buffer.from(recibido), Buffer.from(esperado!));
  if (!ok) return Response.json({ error: "No autorizado." }, { status: 401 });
  // Además, repasa en Stripe los checkouts abiertos por si se perdió algún webhook.
  const checkouts = await sincronizarPendientes(50).catch(() => ({ revisados: 0 }));
  return Response.json({ ...(await entregarPendientes(100)), checkouts });
}

export const GET = POST;
