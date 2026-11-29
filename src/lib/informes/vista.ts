/**
 * Estado de la pantalla de informe (fase C): qué se pide, el rango (relativo o fijo), cómo se
 * dibuja, y su viaje en la URL. Funciones puras, sin React: se prueban en tests/vista.test.mts.
 */
import { z } from "zod";
import { aCsv } from "../csv.ts";
import { sumarDias } from "./fechas.ts";
import type { ConsultaEntrada, Resultado } from "./motor.ts";
import type { Formato, IdConjunto } from "./registro.ts";

/** Los conjuntos del registro (una prueba comprueba que coinciden). Aquí sin importar el SQL. */
export const IDS_CONJUNTO: IdConjunto[] = ["ventas", "pedidos", "sesiones", "clientes", "inventario", "rfm"];

// Rango de fechas ------------------------------------------------------------------------

export const ATAJOS = {
  hoy: "Hoy",
  ayer: "Ayer",
  ult7: "Últimos 7 días",
  ult30: "Últimos 30 días",
  ult90: "Últimos 90 días",
  ult365: "Últimos 365 días",
  semana: "Semana hasta hoy",
  mes: "Mes hasta hoy",
  trimestre: "Trimestre hasta hoy",
  ano: "Año hasta hoy",
  mes_pasado: "Mes pasado",
  ult12meses: "Últimos 12 meses",
  ano_pasado: "Año pasado",
} as const;
export type Atajo = keyof typeof ATAJOS;
export type Rango = { atajo: Atajo } | { desde: string; hasta: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();

/** Fechas de un atajo a partir de «hoy» en la zona de la tienda. Los relativos se recalculan cada día. */
export function resolverRango(r: Rango, hoy: string): { desde: string; hasta: string } {
  if (!("atajo" in r)) return r;
  const [a, m] = hoy.split("-").map(Number);
  switch (r.atajo) {
    case "hoy":
      return { desde: hoy, hasta: hoy };
    case "ayer": {
      const ayer = sumarDias(hoy, -1);
      return { desde: ayer, hasta: ayer };
    }
    case "ult7":
      return { desde: sumarDias(hoy, -6), hasta: hoy };
    case "ult30":
      return { desde: sumarDias(hoy, -29), hasta: hoy };
    case "ult90":
      return { desde: sumarDias(hoy, -89), hasta: hoy };
    case "ult365":
      return { desde: sumarDias(hoy, -364), hasta: hoy };
    case "semana": {
      const dow = (new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7;
      return { desde: sumarDias(hoy, -dow), hasta: hoy };
    }
    case "mes":
      return { desde: `${a}-${pad(m)}-01`, hasta: hoy };
    case "trimestre":
      return { desde: `${a}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}-01`, hasta: hoy };
    case "ano":
      return { desde: `${a}-01-01`, hasta: hoy };
    case "mes_pasado": {
      const [pa, pm] = m === 1 ? [a - 1, 12] : [a, m - 1];
      return { desde: `${pa}-${pad(pm)}-01`, hasta: `${pa}-${pad(pm)}-${pad(ultimoDia(pa, pm))}` };
    }
    case "ult12meses": {
      const [pa, pm] = m === 12 ? [a, 1] : [a - 1, m + 1];
      return { desde: `${pa}-${pad(pm)}-01`, hasta: hoy };
    }
    case "ano_pasado":
      return { desde: `${a - 1}-01-01`, hasta: `${a - 1}-12-31` };
  }
}

/**
 * «31 oct – 29 nov 2026». Hecho a mano y no con Intl.formatRange: Node y el navegador ponen
 * espacios distintos alrededor del guion y el texto no coincidía al hidratar.
 */
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
export function textoFecha(f: string, conAno = true) {
  const [a, m, d] = f.split("-").map(Number);
  return `${d} ${MESES[m - 1]}${conAno ? ` ${a}` : ""}`;
}
/** «Recencia (R)» → «recencia (R)», «SKU» → «SKU»: minúscula solo la inicial de una palabra normal. */
export const enMinuscula = (t: string) => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

export function textoRango(r: { desde: string; hasta: string }) {
  if (r.desde === r.hasta) return textoFecha(r.desde);
  const mismoAno = r.desde.slice(0, 4) === r.hasta.slice(0, 4);
  return `${textoFecha(r.desde, !mismoAno)} – ${textoFecha(r.hasta)}`;
}

// Visualización ---------------------------------------------------------------------------

export const TIPOS_VISTA = {
  linea: "Línea",
  area: "Áreas",
  barras: "Barras verticales",
  barras_h: "Barras horizontales",
  calendario: "Mapa de calor de calendario",
  arbol: "Mapa de árbol",
  dispersion: "Dispersión",
  cascada: "Cascada",
  embudo: "Embudo",
  rfm: "Cuadrícula RFM",
  kpi: "Cifra destacada",
  lista_dimension: "Lista por dimensión",
  lista_metrica: "Lista por métrica",
  tabla: "Solo tabla",
} as const;
export type TipoVista = keyof typeof TIPOS_VISTA;
export const MODOS_BARRAS = { simple: "Simple", agrupada: "Agrupadas", apilada: "Apiladas" } as const;
export type ModoBarras = keyof typeof MODOS_BARRAS;

const esquemaVista = z.object({
  tipo: z.enum(Object.keys(TIPOS_VISTA) as [TipoVista, ...TipoVista[]]).default("linea"),
  modo: z.enum(["simple", "agrupada", "apilada"]).default("simple"),
  comparacion: z.boolean().default(true),
  leyenda: z.boolean().default(true),
  resumen: z.boolean().default(true),
});
export type Vista = z.infer<typeof esquemaVista>;

// Estado completo -------------------------------------------------------------------------

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const esquemaEstado = z.object({
  conjunto: z.string(),
  metricas: z.array(z.string()).default([]),
  dimensiones: z.array(z.string()).default([]),
  filtros: z.array(z.object({ dimension: z.string(), operador: z.string(), valores: z.array(z.string()).default([]) })).default([]),
  rango: z.union([z.object({ atajo: z.enum(Object.keys(ATAJOS) as [Atajo, ...Atajo[]]) }), z.object({ desde: fecha, hasta: fecha })]).default({ atajo: "ult30" }),
  comparar: z.union([z.enum(["no", "periodo_anterior", "ano_anterior"]), z.object({ desde: fecha, hasta: fecha })]).default("periodo_anterior"),
  orden: z.object({ campo: z.string(), dir: z.enum(["asc", "desc"]) }).optional(),
  vista: esquemaVista.default(esquemaVista.parse({})),
});
export type EstadoInforme = z.infer<typeof esquemaEstado>;

/** Informe por defecto de cada conjunto (el que se abre al cambiar de conjunto). */
export const INICIAL: Record<IdConjunto, Pick<EstadoInforme, "metricas" | "dimensiones">> = {
  ventas: { metricas: ["ventas_totales", "pedidos", "valor_medio_pedido"], dimensiones: ["dia"] },
  pedidos: { metricas: ["pedidos", "valor_medio_pedido"], dimensiones: ["dia"] },
  sesiones: { metricas: ["sesiones", "tasa_conversion"], dimensiones: ["dia"] },
  clientes: { metricas: ["clientes", "clientes_con_pedido"], dimensiones: ["dia"] },
  inventario: { metricas: ["entradas", "salidas"], dimensiones: ["dia"] },
  rfm: { metricas: ["clientes", "gasto"], dimensiones: ["segmento"] },
};

export function estadoInicial(conjunto: IdConjunto = "ventas"): EstadoInforme {
  return esquemaEstado.parse({ conjunto, ...INICIAL[conjunto] });
}

/** Estado → texto para la URL (JSON en base64url, como hace la referencia con su consulta). */
export function codificar(e: EstadoInforme): string {
  const bytes = new TextEncoder().encode(JSON.stringify(e));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Texto de la URL → estado. Si está roto o es de otra versión, el informe por defecto. */
export function decodificar(texto: string | undefined | null, conjuntoPorDefecto: IdConjunto = "ventas"): EstadoInforme {
  if (!texto || texto.length > 8000) return estadoInicial(conjuntoPorDefecto);
  try {
    const bin = atob(texto.replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const e = esquemaEstado.parse(JSON.parse(json));
    if (!IDS_CONJUNTO.includes(e.conjunto as IdConjunto)) return estadoInicial(conjuntoPorDefecto);
    return e;
  } catch {
    return estadoInicial(conjuntoPorDefecto);
  }
}

/** Lo que se manda al motor. Las métricas o dimensiones que no existan las rechaza el motor con su mensaje. */
export function consultaDe(e: EstadoInforme, hoy: string): ConsultaEntrada {
  return {
    conjunto: e.conjunto as IdConjunto,
    metricas: e.metricas,
    dimensiones: e.dimensiones,
    // Un filtro a medio hacer (sin valores) no se aplica todavía.
    filtros: e.filtros.filter((f) => f.operador === "vacio" || f.operador === "no_vacio" || f.valores.length > 0) as ConsultaEntrada["filtros"],
    ...resolverRango(e.rango, hoy),
    comparar: e.comparar,
    orden: e.orden,
    limite: 250,
  };
}

// Formato ---------------------------------------------------------------------------------

export function formatear(v: number | null, f: Formato | undefined, moneda: string, idioma: string, compacto = false): string {
  if (v === null || v === undefined) return "—";
  switch (f) {
    case "dinero":
      return new Intl.NumberFormat(idioma, { style: "currency", currency: moneda, ...(compacto ? { notation: "compact", maximumFractionDigits: 1 } : {}) }).format(v / 100);
    case "porcentaje":
      return `${(v * 100).toLocaleString("es-ES", { maximumFractionDigits: compacto ? 0 : 1 })} %`;
    case "horas":
      return `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} h`;
    case "decimal":
      return v.toLocaleString("es-ES", { maximumFractionDigits: 2 });
    default:
      return v.toLocaleString("es-ES", compacto ? { notation: "compact", maximumFractionDigits: 1 } : {});
  }
}

/** «↑12 %», «↓3 %» o null si no hay base para comparar. */
export function variacion(actual: number | null, anterior: number | null): { texto: string; sube: boolean | null } | null {
  if (actual === null || anterior === null || anterior === 0) return null;
  const v = Math.round(((actual - anterior) / Math.abs(anterior)) * 100);
  return { texto: `${v > 0 ? "↑" : v < 0 ? "↓" : ""}${Math.abs(v)} %`, sube: v === 0 ? null : v > 0 };
}

// Series de la gráfica --------------------------------------------------------------------

/**
 * Paleta categórica (validada con el validador de dataviz sobre blanco: banda de luminosidad,
 * croma, separación para daltonismo ≥ 9,1 y visión normal ≥ 22,9). Empieza por el rojo de marca.
 * Tres tonos quedan por debajo de 3:1 contra el blanco, así que la gráfica lleva SIEMPRE leyenda
 * y tabla. Orden fijo: un color sigue a su serie, no a su posición en el ranking.
 */
export const PALETA = ["#de2a2a", "#2a78d6", "#1baf7a", "#eda100", "#6250d6", "#e87ba4", "#008300"] as const;
export const COLOR_COMPARACION = "#ee8f8f";
export const MAX_SERIES = PALETA.length;

export type Serie = { id: string; nombre: string; color: string; valores: (number | null)[]; comparacion: (number | null)[] | null };
export type DatosGrafica = {
  categorias: { etiqueta: string; etiquetaComparacion: string | null }[];
  series: Serie[];
  formato: Formato;
  /** Métricas que no caben en la gráfica porque usan otra unidad (nunca dos ejes). */
  fueraDeGrafica: string[];
  agrupadoEnOtros: number;
};

/**
 * Del resultado a series. Reglas:
 * - Eje X: la primera dimensión. Sin dimensiones no hay gráfica (cifra destacada).
 * - Con una dimensión, cada métrica es una serie, pero solo las de la misma unidad que la primera.
 * - Con dos dimensiones, la primera métrica repartida por los valores de la segunda: las 6 más
 *   grandes y el resto en «Otros» (solo si la métrica se puede sumar).
 * - La comparación se dibuja solo con una serie (si no, la gráfica se vuelve ilegible).
 */
export function seriesDe(r: Resultado, sumable: (id: string) => boolean): DatosGrafica | null {
  const dims = r.columnas.filter((c) => c.tipo === "dimension");
  const mets = r.columnas.filter((c) => c.tipo === "metrica");
  if (dims.length === 0 || mets.length === 0) return null;
  const formato = mets[0].formato ?? "numero";

  if (dims.length === 1) {
    // Misma unidad y mismo tipo (sumas con sumas, medias con medias): un total y una media en
    // el mismo eje engañan aunque los dos sean euros.
    const tipo = sumable(mets[0].id);
    const usadas = mets
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => (m.formato ?? "numero") === formato && sumable(m.id) === tipo)
      .slice(0, MAX_SERIES);
    const fuera = mets.filter((m) => !usadas.some((u) => u.m.id === m.id)).map((m) => m.nombre);
    const una = usadas.length === 1;
    return {
      categorias: r.filas.map((f) => ({ etiqueta: f.dimensiones[0].etiqueta, etiquetaComparacion: f.dimensionesComparacion?.[0]?.etiqueta ?? null })),
      series: usadas.map(({ m, i }, k) => ({
        id: m.id,
        nombre: m.nombre,
        color: PALETA[k],
        valores: r.filas.map((f) => f.valores[i]),
        comparacion: una && r.comparacion ? r.filas.map((f) => f.comparacion?.[i] ?? null) : null,
      })),
      formato,
      fueraDeGrafica: fuera,
      agrupadoEnOtros: 0,
    };
  }

  // Dos o más dimensiones: X = primera, series = segunda, valor = primera métrica.
  const xs: string[] = [];
  const etiquetaX = new Map<string, { etiqueta: string; comp: string | null }>();
  // Eje de tiempo completo (también las horas o días sin datos).
  for (const c of r.ejeTiempo ?? []) {
    xs.push(String(c.valor));
    etiquetaX.set(String(c.valor), { etiqueta: c.etiqueta, comp: null });
  }
  const grupos = new Map<string, { nombre: string; total: number; valores: Map<string, number> }>();
  for (const f of r.filas) {
    const x = String(f.dimensiones[0].valor);
    if (!etiquetaX.has(x)) {
      xs.push(x);
      etiquetaX.set(x, { etiqueta: f.dimensiones[0].etiqueta, comp: f.dimensionesComparacion?.[0]?.etiqueta ?? null });
    }
    const g = String(f.dimensiones[1].valor);
    const v = f.valores[0] ?? 0;
    const grupo = grupos.get(g) ?? { nombre: f.dimensiones[1].etiqueta, total: 0, valores: new Map() };
    grupo.total += Math.abs(v);
    grupo.valores.set(x, (grupo.valores.get(x) ?? 0) + v);
    grupos.set(g, grupo);
  }
  const orden = [...grupos.entries()].sort((a, b) => b[1].total - a[1].total);
  const puedeSumar = sumable(mets[0].id);
  const max = orden.length > MAX_SERIES && puedeSumar ? MAX_SERIES - 1 : MAX_SERIES;
  const visibles = orden.slice(0, max);
  const resto = orden.slice(max);
  const series: Serie[] = visibles.map(([id, g], k) => ({
    id,
    nombre: g.nombre,
    color: PALETA[k],
    valores: xs.map((x) => g.valores.get(x) ?? 0),
    comparacion: null,
  }));
  if (resto.length && puedeSumar) {
    series.push({
      id: "__otros",
      nombre: "Otros",
      color: PALETA[series.length],
      valores: xs.map((x) => resto.reduce((a, [, g]) => a + (g.valores.get(x) ?? 0), 0)),
      comparacion: null,
    });
  }
  return {
    categorias: xs.map((x) => ({ etiqueta: etiquetaX.get(x)!.etiqueta, etiquetaComparacion: etiquetaX.get(x)!.comp })),
    series,
    formato,
    fueraDeGrafica: mets.slice(1).map((m) => m.nombre),
    agrupadoEnOtros: puedeSumar ? resto.length : 0,
  };
}

/** Escala «bonita» con el 0 siempre dentro (también para valores negativos, como las devoluciones). */
export function escala(min: number, max: number): { min: number; max: number; marcas: number[] } {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return { min: 0, max: 1, marcas: [0, 1] };
  const bruto = (hi - lo) / 4;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= bruto) ?? 10 * p;
  const a = Math.floor(lo / paso) * paso;
  const b = Math.ceil(hi / paso) * paso;
  const marcas: number[] = [];
  for (let v = a; v <= b + paso / 2; v += paso) marcas.push(Math.round(v * 1e9) / 1e9);
  return { min: a, max: b, marcas };
}

// Exportar ---------------------------------------------------------------------------------

/**
 * CSV del informe para Excel en español («;», coma decimal, BOM). El resumen va primero, como en
 * la tabla; con comparación, cada métrica lleva su columna «· comparación». Los importes van en
 * unidades (no céntimos) y los porcentajes en tanto por cien.
 */
export function csvDeResultado(r: Resultado, moneda: string): string {
  const dims = r.columnas.filter((c) => c.tipo === "dimension");
  const mets = r.columnas.filter((c) => c.tipo === "metrica");
  const comp = Boolean(r.comparacion);
  const num = (v: number | null | undefined, f?: Formato) => {
    if (v === null || v === undefined) return "";
    const x = f === "dinero" ? v / 100 : f === "porcentaje" ? v * 100 : v;
    return String(Math.round(x * 100) / 100).replace(".", ",");
  };
  const cabecera = [
    ...dims.map((d) => d.nombre),
    ...mets.flatMap((m) => {
      const n = `${m.nombre}${m.formato === "porcentaje" ? " (%)" : m.formato === "dinero" ? ` (${moneda})` : m.formato === "horas" ? " (h)" : ""}`;
      return comp ? [n, `${n} · comparación`] : [n];
    }),
  ];
  const celdas = (valores: (number | null)[], comparacion: (number | null)[] | null | undefined) =>
    mets.flatMap((m, i) => (comp ? [num(valores[i], m.formato), num(comparacion?.[i], m.formato)] : [num(valores[i], m.formato)]));
  const resumen = [...dims.map((_, i) => (i === 0 ? "Resumen" : "")), ...celdas(r.totales, r.totalesComparacion)];
  const filas = r.filas.map((f) => [...f.dimensiones.map((d) => d.etiqueta), ...celdas(f.valores, f.comparacion)]);
  return aCsv(cabecera, [resumen, ...filas]);
}
