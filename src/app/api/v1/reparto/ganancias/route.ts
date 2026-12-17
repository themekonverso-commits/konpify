import { ErrorApi } from "@/lib/api/http";
import { CABECERAS, identificarRepartidor, leer, respuestaError } from "@/lib/reparto/api";

/**
 * GET /api/v1/reparto/ganancias?dias=30 — las entregas hechas por el repartidor en los últimos N días (1–90),
 * con lo que ganó en cada una y el pago por entrega vigente. Sin datos del cliente.
 */
export async function GET(req: Request) {
  try {
    const ctx = await identificarRepartidor(req);
    const dias = Number(new URL(req.url).searchParams.get("dias") ?? "30");
    if (!Number.isInteger(dias) || dias < 1 || dias > 90) throw new ErrorApi(400, "parametro_no_valido", "«dias» tiene que ser un número entre 1 y 90.");
    // Un día de margen: el corte exacto por días lo hace la app con la zona horaria de la tienda.
    const desde = new Date(Date.now() - (dias + 1) * 86_400_000).toISOString();
    const [{ g }] = await leer((tx) => tx<{ g: unknown }[]>`select privado.reparto_ganancias(${ctx.tienda}, ${ctx.repartidor}, ${desde}::timestamptz) as g`);
    return Response.json(g, { headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "ganancias");
  }
}
