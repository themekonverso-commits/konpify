import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import type { Tx } from "@/lib/db/sesion";
import { CABECERAS, claveIdempotencia, cuerpoJson, escribir, identificarRepartidor, respuestaError, type ContextoReparto } from "@/lib/reparto/api";

const motivo = z.object({ motivo: z.string({ error: "Indica el motivo." }).trim().min(1, { error: "Indica el motivo." }).max(500) });
const cobro = z.object({
  metodo: z.enum(["efectivo", "datafono"], { error: "metodo tiene que ser «efectivo» o «datafono»." }),
  importe_cents: z.number().int().min(0).optional(),
});
const nada = z.object({});

/** Cada acción: su cuerpo y la función de la base de datos que aplica la transición. */
const ACCIONES = {
  aceptar: { esquema: nada, hacer: (tx: Tx, c: ContextoReparto, id: string) => tx`select privado.reparto_aceptar(${c.tienda}, ${c.repartidor}, ${id})` },
  recoger: { esquema: nada, hacer: (tx: Tx, c: ContextoReparto, id: string) => tx`select privado.reparto_recoger(${c.tienda}, ${c.repartidor}, ${id})` },
  llegar: { esquema: nada, hacer: (tx: Tx, c: ContextoReparto, id: string) => tx`select privado.reparto_llegar(${c.tienda}, ${c.repartidor}, ${id})` },
  entregar: { esquema: nada, hacer: (tx: Tx, c: ContextoReparto, id: string) => tx`select privado.reparto_entregar(${c.tienda}, ${c.repartidor}, ${id})` },
  rechazar: {
    esquema: motivo,
    hacer: (tx: Tx, c: ContextoReparto, id: string, d: z.infer<typeof motivo>) => tx`select privado.reparto_rechazar(${c.tienda}, ${c.repartidor}, ${id}, ${d.motivo})`,
  },
  fallar: {
    esquema: motivo,
    hacer: (tx: Tx, c: ContextoReparto, id: string, d: z.infer<typeof motivo>) => tx`select privado.reparto_fallar(${c.tienda}, ${c.repartidor}, ${id}, ${d.motivo})`,
  },
  cobrar: {
    esquema: cobro,
    hacer: (tx: Tx, c: ContextoReparto, id: string, d: z.infer<typeof cobro>) =>
      tx`select privado.reparto_cobrar(${c.tienda}, ${c.repartidor}, ${id}, ${d.metodo}, ${d.importe_cents ?? null})`,
  },
} as const;

/**
 * POST /api/v1/reparto/entregas/{id}/{aceptar|recoger|rechazar|llegar|cobrar|entregar|fallar}
 * Exige Idempotency-Key. Responde con la entrega ya actualizada.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; accion: string }> }) {
  try {
    const ctx = await identificarRepartidor(req);
    const { id, accion } = await params;
    if (!z.uuid().safeParse(id).success || !Object.hasOwn(ACCIONES, accion)) throw new ErrorApi(404, "no_encontrado", "No encontrado.");
    const clave = claveIdempotencia(req);
    const a = ACCIONES[accion as keyof typeof ACCIONES];
    const datos = a.esquema.safeParse(await cuerpoJson(req));
    if (!datos.success) throw new ErrorApi(422, "datos_no_validos", datos.error.issues[0]?.message ?? "Datos no válidos.");

    const r = await escribir(ctx, clave, `${accion}:${id}`, async (tx) => {
      await (a.hacer as (tx: Tx, c: ContextoReparto, id: string, d: unknown) => Promise<unknown>)(tx, ctx, id, datos.data);
      const [{ entrega }] = await tx<{ entrega: unknown }[]>`select privado.reparto_entrega(${ctx.tienda}, ${ctx.repartidor}, ${id}) as entrega`;
      return { delivery: entrega };
    });
    return Response.json(r.datos, { status: r.estado, headers: CABECERAS });
  } catch (error) {
    return respuestaError(error, "entregas/{id}/{accion}");
  }
}
