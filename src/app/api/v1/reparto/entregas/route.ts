import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, identificarRepartidor, leer, respuestaError } from "@/lib/reparto/api";

/**
 * GET /api/v1/reparto/entregas?estado=activas|hoy — las entregas del repartidor.
 * Antes de aceptar solo llevan la zona, el número de artículos, el total y si hay que cobrar.
 */
export async function GET(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const estado = new URL(req.url).searchParams.get("estado") ?? "activas";
    if (estado !== "activas" && estado !== "hoy") throw new ErrorApi(422, "datos_no_validos", "estado tiene que ser «activas» u «hoy».");
    const [{ entregas }] = await leer((tx) => tx<{ entregas: unknown }[]>`
      select privado.reparto_entregas(${ctx.tienda}, ${ctx.repartidor}, ${estado}) as entregas`);
    return Response.json({ deliveries: entregas }, { headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "entregas");
  }
}
