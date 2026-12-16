import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, identificarRepartidor, leer, respuestaError } from "@/lib/reparto/api";

/** GET /api/v1/reparto/entregas/{id} — una entrega del repartidor. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await identificarRepartidor(req);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new ErrorApi(404, "no_encontrado", "Entrega no encontrada.");
    const [{ entrega }] = await leer((tx) => tx<{ entrega: unknown }[]>`
      select privado.reparto_entrega(${ctx.tienda}, ${ctx.repartidor}, ${id}) as entrega`);
    return Response.json({ delivery: entrega }, { headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "entregas/{id}");
  }
}
