import type { TonoPastilla } from "@/components/panel/pastilla";

/** Estado de una entrega, como se enseña en el panel. */
export const ESTADO_REPARTO: Record<string, { texto: string; tono: TonoPastilla }> = {
  asignada: { texto: "Por aceptar", tono: "atencion" },
  aceptada: { texto: "Aceptada", tono: "neutro" },
  en_camino: { texto: "En camino", tono: "hecho" },
  en_destino: { texto: "En el destino", tono: "hecho" },
  entregada: { texto: "Entregada", tono: "hecho" },
  rechazada: { texto: "Rechazada", tono: "critico" },
  fallida: { texto: "No entregada", tono: "critico" },
  cancelada: { texto: "Quitada", tono: "neutro" },
};

export const VIVAS = ["asignada", "aceptada", "en_camino", "en_destino"] as const;

export const VEHICULOS: Record<string, string> = { moto: "Moto", coche: "Coche", bici: "Bici", a_pie: "A pie" };

export const METODO_COBRO: Record<string, string> = { efectivo: "en efectivo", datafono: "con datáfono" };
