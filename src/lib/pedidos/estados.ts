import type { TonoPastilla } from "@/components/panel/pastilla";

/** Estado de pago → texto y tono de la pastilla. */
export const ESTADO_PAGO: Record<string, { texto: string; tono: TonoPastilla }> = {
  pending: { texto: "Pago pendiente", tono: "atencion" },
  authorized: { texto: "Autorizado", tono: "atencion" },
  partially_paid: { texto: "Pagado parcialmente", tono: "atencion" },
  paid: { texto: "Pagado", tono: "neutro" },
  partially_refunded: { texto: "Reembolsado parcialmente", tono: "neutro" },
  refunded: { texto: "Reembolsado", tono: "neutro" },
  voided: { texto: "Anulado", tono: "neutro" },
  expired: { texto: "Caducado", tono: "neutro" },
};

/** Estado de preparación → texto y tono. */
export const ESTADO_PREPARACION: Record<string, { texto: string; tono: TonoPastilla }> = {
  unfulfilled: { texto: "No preparado", tono: "atencion" },
  partially_fulfilled: { texto: "Preparado parcialmente", tono: "atencion" },
  fulfilled: { texto: "Preparado", tono: "hecho" },
  restocked: { texto: "Repuesto", tono: "neutro" },
};

/** Estado de entrega (seguimiento del pedido) → texto y tono. null = recibido. */
export const ESTADO_ENTREGA: Record<string, { texto: string; tono: TonoPastilla }> = {
  preparing: { texto: "En preparación", tono: "atencion" },
  ready: { texto: "Listo", tono: "hecho" },
  on_the_way: { texto: "En camino", tono: "atencion" },
  delivered: { texto: "Entregado", tono: "hecho" },
};

export const MOTIVOS_CANCELACION: Record<string, string> = {
  customer: "El cliente cambió de opinión",
  inventory: "Sin existencias",
  declined: "Pago rechazado",
  fraud: "Pedido fraudulento",
  staff: "Error del personal",
  other: "Otro",
};

/** Método de pago fuera de la pasarela (null = el normal). */
export const METODO_PAGO: Record<string, string> = {
  cash_on_delivery: "Contra entrega · efectivo",
};

export const ORIGEN: Record<string, string> = {
  admin: "Panel",
  web: "Tienda online",
  api: "API",
  draft: "Pedido preliminar",
};

/** Filtros de la lista de pedidos (?estado=…). */
export const FILTROS_PEDIDOS = {
  todos: "Todos",
  "sin-preparar": "No preparados",
  "sin-pagar": "Pago pendiente",
  abiertos: "Abiertos",
  archivados: "Archivados",
  cancelados: "Cancelados",
} as const;

export type FiltroPedidos = keyof typeof FILTROS_PEDIDOS;
