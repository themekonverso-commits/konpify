import { z } from "zod";
import { autenticar, ErrorApi } from "@/lib/api/http";
import { estadoCheckout } from "@/lib/pagos/checkout";

/**
 * GET /api/storefront/v1/checkouts/{id} — estado del checkout y su pedido (clave de servidor).
 * La página de «gracias» de la tienda lo llama al volver de Stripe: si el webhook aún no ha
 * llegado, Konpify lo comprueba directamente con Stripe y crea el pedido.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await autenticar(req, "checkouts:write");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new ErrorApi(404, "no_encontrado", "Checkout no encontrado.");
    return Response.json(await estadoCheckout(ctx.tienda, id), { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    if (error instanceof ErrorApi) return Response.json({ error: { codigo: error.codigo, mensaje: error.message } }, { status: error.estado });
    console.error("[api] checkouts/{id}", error);
    return Response.json({ error: { codigo: "error_interno", mensaje: "Error interno." } }, { status: 500 });
  }
}
