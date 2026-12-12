import { z } from "zod";
import { autenticar, ErrorApi } from "@/lib/api/http";
import { pedidoParaSeguimiento } from "@/lib/pedidos/seguimiento";

/**
 * GET /api/storefront/v1/orders/{id} — estado del pedido para la página de seguimiento de la tienda
 * (clave de servidor, `orders:read`). La tienda lo consulta cada pocos segundos mientras el cliente mira.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await autenticar(req, "orders:read");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) throw new ErrorApi(404, "no_encontrado", "Pedido no encontrado.");
    return Response.json(await pedidoParaSeguimiento(ctx.tienda, id), {
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if (error instanceof ErrorApi) return Response.json({ error: { codigo: error.codigo, mensaje: error.message } }, { status: error.estado });
    console.error("[api] orders/{id}", error);
    return Response.json({ error: { codigo: "error_interno", mensaje: "Error interno." } }, { status: 500 });
  }
}
