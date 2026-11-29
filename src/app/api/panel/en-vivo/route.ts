import { datosEnVivo } from "@/lib/informes/servidor";
import { tiendaActiva } from "@/lib/tiendas";

/** GET /api/panel/en-vivo — datos de la vista en tiempo real (sesión del panel; se sondea cada 10 s). */
export async function GET() {
  const tienda = await tiendaActiva();
  if (!tienda) return Response.json({ error: "Primero crea una tienda." }, { status: 400 });
  return Response.json(await datosEnVivo(tienda), { headers: { "Cache-Control": "no-store" } });
}
