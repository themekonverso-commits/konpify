import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, claveIdempotencia, cuerpoJson, escribir, identificarRepartidor, respuestaError } from "@/lib/reparto/api";

const esquema = z.object({ online: z.boolean({ error: "online tiene que ser true o false." }) });

/** POST /api/v1/reparto/conexion — el repartidor se conecta (puede recibir pedidos) o se desconecta. */
export async function POST(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const clave = claveIdempotencia(req);
    const d = esquema.safeParse(await cuerpoJson(req));
    if (!d.success) throw new ErrorApi(422, "datos_no_validos", d.error.issues[0]?.message ?? "Datos no válidos.");
    const r = await escribir(ctx, clave, `conexion:${d.data.online}`, async (tx) => {
      const [{ online }] = await tx<{ online: boolean }[]>`select privado.reparto_conectar(${ctx.tienda}, ${ctx.repartidor}, ${d.data.online}) as online`;
      return { online };
    });
    return Response.json(r.datos, { status: r.estado, headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "conexion");
  }
}
