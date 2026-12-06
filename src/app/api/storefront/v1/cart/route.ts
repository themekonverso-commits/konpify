import { z } from "zod";
import { comoApi } from "@/lib/db/contextos";
import { ErrorApi, manejadorEscritura, preflight } from "@/lib/api/http";

/**
 * POST /api/storefront/v1/cart — totales del carrito con descuentos (clave de lectura, catalog:read).
 * No escribe nada ni reserva existencias: la tienda lo llama cada vez que cambia el carrito o el
 * cliente escribe un código. El cálculo es el mismo que al crear el pedido. Ver docs/API.md.
 */
const esquema = z.object({
  lines: z
    .array(z.object({ variant_id: z.uuid({ error: "variant_id tiene que ser un UUID." }), quantity: z.number().int().min(1).max(10000) }))
    .min(1, { error: "El carrito necesita al menos un producto." })
    .max(250, { error: "Máximo 250 líneas por carrito." }),
  country: z.string().regex(/^[A-Za-z]{2}$/, { error: "country tiene que ser un código ISO de 2 letras." }).optional(),
  shipping_rate_id: z.uuid({ error: "shipping_rate_id tiene que ser un UUID." }).nullable().optional(),
  discount_codes: z
    .array(z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, { error: "Código de descuento no válido." }))
    .max(10, { error: "Como máximo 10 códigos por carrito." })
    .optional(),
});

/** Errores de negocio de Postgres → respuesta de la API (el resto, 500). */
function errorDeBase(error: unknown): never {
  const e = error as { code?: string; message?: string };
  if (e?.code === "P0001") throw new ErrorApi(422, "datos_no_validos", e.message ?? "Datos no válidos.");
  if (e?.code === "P0002") throw new ErrorApi(404, "no_encontrado", e.message ?? "No encontrado.");
  throw error;
}

export const POST = manejadorEscritura(
  "catalog:read",
  async (ctx, cuerpo) => {
    const e = esquema.safeParse(cuerpo);
    if (!e.success) throw new ErrorApi(422, "datos_no_validos", e.error.issues[0]?.message ?? "Datos no válidos.");
    // Los códigos de menos de 3 caracteres no pueden existir: se dejan pasar para que vuelvan como rechazados.
    const codigos = [...new Set((e.data.discount_codes ?? []).map((c) => c.toUpperCase()))];
    try {
      const [{ r }] = await comoApi(
        ctx.tienda,
        (tx) => tx<{ r: unknown }[]>`
          select public.calcular_carrito_api(${JSON.stringify(e.data.lines)}::text::jsonb, ${e.data.country?.toUpperCase() ?? null},
            ${e.data.shipping_rate_id ?? null}, ${codigos}::text[]) as r`,
      );
      return { estado: 200, datos: { cart: r } };
    } catch (error) {
      errorDeBase(error);
    }
  },
  32 * 1024,
);

export const OPTIONS = preflight;
