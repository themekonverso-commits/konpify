import { timingSafeEqual } from "node:crypto";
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
  return Response.json(await entregarPendientes(100));
}

export const GET = POST;
