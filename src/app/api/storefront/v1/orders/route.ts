import { ErrorApi, manejadorEscritura, preflight } from "@/lib/api/http";
import { crearPedidoContraEntrega, esquemaPedidoContraEntrega } from "@/lib/pedidos/contra-entrega";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";

/** POST /orders: pedido contra entrega (efectivo al recibirlo). Solo con clave de servidor (`orders:write`). */
export const POST = manejadorEscritura("orders:write", async (ctx, cuerpo, req) => {
  const e = esquemaPedidoContraEntrega.safeParse(cuerpo);
  if (!e.success) throw new ErrorApi(422, "datos_no_validos", e.error.issues[0]?.message ?? "Datos no válidos.");
  const clave = req.headers.get("idempotency-key")?.trim() || null;
  if (clave && (clave.length > 255 || !/^[\x21-\x7e]+$/.test(clave))) throw new ErrorApi(422, "datos_no_validos", "Idempotency-Key no válida.");
  const { estado, pedido } = await crearPedidoContraEntrega(ctx.tienda, e.data, clave);
  if (estado === 201) programarEntregaWebhooks();
  return { estado, datos: { order: pedido } };
}, 32 * 1024);

export const OPTIONS = preflight;
