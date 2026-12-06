import { ErrorApi, manejadorEscritura, preflight } from "@/lib/api/http";
import { crearCheckout, esquemaCheckout } from "@/lib/pagos/checkout";

/**
 * POST /api/storefront/v1/checkouts — crea un pago con Stripe (clave de servidor, checkouts:write).
 * Konpify recalcula todo y devuelve la URL de Stripe; el pedido se crea cuando Stripe confirma el
 * cobro. Admite la cabecera Idempotency-Key. Ver docs/API.md.
 */
export const POST = manejadorEscritura(
  "checkouts:write",
  async (ctx, cuerpo, req) => {
    const e = esquemaCheckout.safeParse(cuerpo);
    if (!e.success) throw new ErrorApi(422, "datos_no_validos", e.error.issues[0]?.message ?? "Datos no válidos.");
    const clave = req.headers.get("idempotency-key")?.trim() || null;
    if (clave && (clave.length > 255 || !/^[\x21-\x7e]+$/.test(clave))) throw new ErrorApi(422, "datos_no_validos", "Idempotency-Key no válida.");
    return { estado: 201, datos: await crearCheckout(ctx.tienda, e.data, clave) };
  },
  32 * 1024,
);

export const OPTIONS = preflight;
