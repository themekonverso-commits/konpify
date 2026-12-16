import { CABECERAS, identificarRepartidor, leer, respuestaError } from "@/lib/reparto/api";

/** GET /api/v1/reparto/yo — el repartidor y los ajustes de reparto de la tienda. */
export async function GET(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const [{ yo }] = await leer((tx) => tx<{ yo: unknown }[]>`select privado.reparto_yo(${ctx.tienda}, ${ctx.repartidor}) as yo`);
    return Response.json(yo, { headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "yo");
  }
}
