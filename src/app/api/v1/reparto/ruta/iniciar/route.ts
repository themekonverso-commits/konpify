import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, claveIdempotencia, cuerpoJson, escribir, identificarRepartidor, respuestaError } from "@/lib/reparto/api";

const esquema = z.object({ route_id: z.uuid({ error: "route_id no es válido." }) });

/** POST /api/v1/reparto/ruta/iniciar — todas las entregas aceptadas de la ruta pasan a «En camino». */
export async function POST(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const clave = claveIdempotencia(req);
    const d = esquema.safeParse(await cuerpoJson(req));
    if (!d.success) throw new ErrorApi(422, "datos_no_validos", d.error.issues[0]?.message ?? "Datos no válidos.");
    const r = await escribir(ctx, clave, `iniciar:${d.data.route_id}`, async (tx) => {
      const [{ n }] = await tx<{ n: number }[]>`select privado.reparto_iniciar_ruta(${ctx.tienda}, ${ctx.repartidor}, ${d.data.route_id}) as n`;
      const [{ ruta }] = await tx<{ ruta: unknown }[]>`select privado.reparto_ruta(${ctx.tienda}, ${ctx.repartidor}) as ruta`;
      return { started: n, route: ruta ?? null };
    });
    return Response.json(r.datos, { status: r.estado, headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "ruta/iniciar");
  }
}
