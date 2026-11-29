import { ejecutarInforme } from "@/lib/informes/servidor";

/**
 * POST /api/panel/informes — ejecuta un informe (sesión del panel). Cuerpo: la consulta en JSON
 * (ver `esquemaConsulta` en src/lib/informes/motor.ts). Responde el resultado o 422 con el motivo.
 */
export async function POST(req: Request) {
  const texto = await req.text();
  if (texto.length > 16_384) return Response.json({ error: "Informe demasiado grande." }, { status: 413 });
  let entrada: unknown;
  try {
    entrada = JSON.parse(texto);
  } catch {
    return Response.json({ error: "El cuerpo no es JSON válido." }, { status: 400 });
  }
  const r = await ejecutarInforme(entrada);
  return r.ok ? Response.json(r.resultado, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: r.error }, { status: 422 });
}
