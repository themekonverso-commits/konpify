import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, claveIdempotencia, cuerpoJson, escribir, identificarRepartidor, respuestaError } from "@/lib/reparto/api";

const esquema = z.object({
  route_id: z.uuid({ error: "route_id no es válido." }),
  delivery_ids: z.array(z.uuid(), { error: "delivery_ids tiene que ser una lista de ids." }).min(1).max(100),
});

/** PUT /api/v1/reparto/ruta/orden — nuevo orden de las paradas pendientes (hay que mandarlas todas). */
export async function PUT(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const clave = claveIdempotencia(req);
    const d = esquema.safeParse(await cuerpoJson(req));
    if (!d.success) throw new ErrorApi(422, "datos_no_validos", d.error.issues[0]?.message ?? "Datos no válidos.");
    const r = await escribir(ctx, clave, `orden:${d.data.route_id}`, async (tx) => {
      await tx`select privado.reparto_reordenar(${ctx.tienda}, ${ctx.repartidor}, ${d.data.route_id}, ${d.data.delivery_ids}::uuid[])`;
      const [{ ruta }] = await tx<{ ruta: unknown }[]>`select privado.reparto_ruta(${ctx.tienda}, ${ctx.repartidor}) as ruta`;
      return { route: ruta ?? null };
    });
    return Response.json(r.datos, { status: r.estado, headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "ruta/orden");
  }
}
