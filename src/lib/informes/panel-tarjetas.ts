/**
 * Las 19 tarjetas del panel de estadísticas (fase E) y el periodo en su URL. Sin dependencias de
 * servidor: se prueban en tests/panel.test.mts. La carga está en panel.ts.
 */
import type { IdConjunto } from "./registro.ts";
import { esquemaEstado, type EstadoInforme, type Rango } from "./vista.ts";

export type FormaTarjeta = "kpi" | "linea" | "lista" | "cascada" | "embudo" | "canales" | "cohortes";

type Definicion = {
  id: string;
  titulo: string;
  forma: FormaTarjeta;
  /** Ancho en la rejilla de 4 columnas. */
  ancho: 1 | 2 | 4;
  conjunto: IdConjunto;
  metricas: string[];
  dimensiones?: string[];
  filtros?: EstadoInforme["filtros"];
  orden?: EstadoInforme["orden"];
  limite?: number;
  informe?: string;
  /** Si no basta con la definición de la primera métrica. */
  explicacion?: string;
  formula?: string;
  /** Qué decir cuando no hay datos (p. ej. lo que aún no mide Konpify). */
  vacio?: string;
};

const SOCIAL: EstadoInforme["filtros"] = [{ dimension: "fuente", operador: "es", valores: ["social"] }];

export const TARJETAS: Definicion[] = [
  {
    id: "ventas-brutas",
    titulo: "Ventas brutas",
    forma: "kpi",
    ancho: 1,
    conjunto: "ventas",
    metricas: ["ventas_brutas"],
    dimensiones: ["dia"],
    informe: "ventas-a-lo-largo-del-tiempo",
  },
  {
    id: "clientes-habituales",
    titulo: "Tasa de clientes habituales",
    forma: "kpi",
    ancho: 1,
    conjunto: "ventas",
    metricas: ["tasa_clientes_habituales"],
    dimensiones: ["dia"],
  },
  {
    id: "pedidos-preparados",
    titulo: "Pedidos preparados",
    forma: "kpi",
    ancho: 1,
    conjunto: "pedidos",
    metricas: ["pedidos_preparados"],
    dimensiones: ["dia"],
    informe: "pedidos-preparados",
  },
  {
    id: "pedidos",
    titulo: "Pedidos",
    forma: "kpi",
    ancho: 1,
    conjunto: "pedidos",
    metricas: ["pedidos"],
    dimensiones: ["dia"],
    informe: "pedidos-a-lo-largo-del-tiempo",
  },
  {
    id: "ventas-totales",
    titulo: "Ventas totales a lo largo del tiempo",
    forma: "linea",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["ventas_totales"],
    dimensiones: ["dia"],
    informe: "ventas-a-lo-largo-del-tiempo",
  },
  {
    id: "desglose-ventas",
    titulo: "Desglose de ventas totales",
    forma: "cascada",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["ventas_brutas", "descuentos", "devoluciones", "ventas_netas", "envio", "impuestos_anadidos", "ventas_totales"],
    informe: "resumen-financiero",
    explicacion:
      "De las ventas brutas a las ventas totales: se restan descuentos y devoluciones (ventas netas) y se suman el envío y los impuestos que van aparte del precio.",
    formula: "Ventas brutas − Descuentos + Devoluciones + Envío + Impuestos añadidos",
  },
  {
    id: "sesiones",
    titulo: "Sesiones a lo largo del tiempo",
    forma: "linea",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones"],
    dimensiones: ["dia"],
    informe: "sesiones-a-lo-largo-del-tiempo",
  },
  {
    id: "ventas-por-canal",
    titulo: "Ventas totales por canal de ventas",
    forma: "lista",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["ventas_totales"],
    dimensiones: ["canal"],
    limite: 5,
    informe: "ventas-por-canal",
  },
  {
    id: "valor-medio",
    titulo: "Valor medio del pedido a lo largo del tiempo",
    forma: "linea",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["valor_medio_pedido"],
    dimensiones: ["dia"],
    informe: "valor-medio-del-pedido",
  },
  {
    id: "conversion",
    titulo: "Tasa de conversión a lo largo del tiempo",
    forma: "linea",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["tasa_conversion"],
    dimensiones: ["dia"],
    informe: "tasa-de-conversion",
  },
  {
    id: "ventas-por-producto",
    titulo: "Ventas totales por producto",
    forma: "lista",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["ventas_totales"],
    dimensiones: ["producto"],
    filtros: [{ dimension: "producto", operador: "no_vacio", valores: [] }],
    orden: { campo: "ventas_totales", dir: "desc" },
    limite: 5,
    informe: "ventas-por-producto",
  },
  {
    id: "embudo",
    titulo: "Desglose de la tasa de conversión",
    forma: "embudo",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones", "sesiones_con_carrito", "sesiones_en_pago", "sesiones_con_compra"],
    informe: "embudo-de-conversion",
    explicacion: "De todas las sesiones, cuántas añadieron algo al carrito, cuántas llegaron al pago y cuántas compraron.",
    formula: "Cada paso ÷ Sesiones",
  },
  {
    id: "dispositivo",
    titulo: "Sesiones por tipo de dispositivo",
    forma: "lista",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones"],
    dimensiones: ["dispositivo"],
    limite: 5,
    informe: "sesiones-por-dispositivo",
  },
  {
    id: "ubicacion",
    titulo: "Sesiones por ubicación",
    forma: "lista",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones"],
    dimensiones: ["pais", "ciudad"],
    limite: 5,
    informe: "sesiones-por-ubicacion",
  },
  {
    id: "ventas-sociales",
    titulo: "Ventas totales por referente social",
    forma: "lista",
    ancho: 2,
    conjunto: "ventas",
    metricas: ["ventas_totales"],
    dimensiones: ["nombre_fuente"],
    filtros: SOCIAL,
    limite: 5,
    explicacion: "Ventas de pedidos cuya sesión llegó desde una red social. La sesión se enlaza con su pedido al pagar en el checkout.",
    vacio: "Aún no hay ventas atribuidas a redes sociales. Se enlazan cuando el pedido nace en el checkout de Stripe (bloque 6).",
  },
  {
    id: "sesiones-sociales",
    titulo: "Sesiones por fuente social",
    forma: "lista",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones"],
    dimensiones: ["nombre_fuente"],
    filtros: SOCIAL,
    limite: 5,
    informe: "sesiones-por-referente",
  },
  {
    id: "paginas-destino",
    titulo: "Sesiones por página de destino",
    forma: "lista",
    ancho: 2,
    conjunto: "sesiones",
    metricas: ["sesiones"],
    dimensiones: ["tipo_pagina_destino", "pagina_destino"],
    orden: { campo: "sesiones", dir: "desc" },
    limite: 5,
    informe: "sesiones-por-pagina-de-destino",
  },
  {
    id: "canales",
    titulo: "Rendimiento por canal de marketing",
    forma: "canales",
    ancho: 4,
    conjunto: "sesiones",
    metricas: ["sesiones", "sesiones_con_compra", "tasa_conversion"],
    dimensiones: ["fuente"],
    informe: "conversion-por-fuente",
    explicacion:
      "Sesiones, compras y ventas por tipo de fuente. Las ventas se atribuyen a la fuente de la sesión que terminó en el pedido. Konpify no conoce el gasto en anuncios, así que no calcula ROAS.",
  },
  {
    id: "cohortes",
    titulo: "Análisis de cohorte de clientes",
    forma: "cohortes",
    ancho: 4,
    conjunto: "ventas",
    metricas: [],
    explicacion:
      "Cada fila agrupa a los clientes por el mes de su primer pedido. Cada columna dice qué parte de ellos volvió a comprar ese mes (Mes 0 = el de la primera compra).",
    formula: "Clientes de la cohorte que compraron en el mes N ÷ Clientes de la cohorte",
  },
];

// Periodo en la URL del panel ----------------------------------------------------------------
// ?r=ult30 o ?r=2026-11-01_2026-11-30 · ?c=periodo_anterior | ano_anterior | no | 2026-10-01_2026-10-30

const fecha = /^\d{4}-\d{2}-\d{2}$/;

export function leerPeriodo(r: string | undefined, c: string | undefined): { rango: Rango; comparar: EstadoInforme["comparar"] } {
  const doble = (t: string | undefined) => {
    const [a, b] = (t ?? "").split("_");
    return a && b && fecha.test(a) && fecha.test(b) ? (a <= b ? { desde: a, hasta: b } : { desde: b, hasta: a }) : null;
  };
  const e = esquemaEstado.safeParse({
    conjunto: "ventas",
    rango: doble(r) ?? (r ? { atajo: r } : { atajo: "ult30" }),
    comparar: doble(c) ?? c ?? "periodo_anterior",
  });
  if (!e.success) return { rango: { atajo: "ult30" }, comparar: "periodo_anterior" };
  return { rango: e.data.rango, comparar: e.data.comparar };
}
