/** Temas de webhooks de salida. Los de pedidos y clientes llegan con sus bloques. */
export const TEMAS_WEBHOOK = [
  "products/create",
  "products/update",
  "products/delete",
  "collections/create",
  "collections/update",
  "collections/delete",
  "metaobjects/create",
  "metaobjects/update",
  "metaobjects/delete",
  "metafield_definitions/create",
  "metafield_definitions/update",
  "metafield_definitions/delete",
  "orders/create",
  "orders/paid",
  "orders/fulfilled",
  "orders/cancelled",
  "deliveries/assigned",
  "deliveries/unassigned",
  "deliveries/updated",
] as const;

export type TemaWebhook = (typeof TEMAS_WEBHOOK)[number];
