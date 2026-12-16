import { CABECERAS, identificarRepartidor, leer, respuestaError } from "@/lib/reparto/api";

/** GET /api/v1/reparto/ruta — la ruta abierta del repartidor con sus paradas pendientes en orden (o null). */
export async function GET(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const [{ ruta }] = await leer((tx) => tx<{ ruta: unknown }[]>`select privado.reparto_ruta(${ctx.tienda}, ${ctx.repartidor}) as ruta`);
    return Response.json({ route: ruta ?? null }, { headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "ruta");
  }
}
