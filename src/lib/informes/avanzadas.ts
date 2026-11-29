/**
 * Visualizaciones avanzadas (fase G): qué necesita cada una del informe y la geometría que dibujan
 * (calendario, cascada, mapa de árbol, dispersión, embudo y cuadrícula RFM). Funciones puras, sin
 * React: se prueban en tests/avanzadas.test.mts. Los componentes están en
 * src/components/informes/avanzadas.tsx.
 */
import { sumarDias } from "./fechas.ts";
import type { Catalogo } from "./registro.ts";
import type { EstadoInforme, TipoVista } from "./vista.ts";

// Colores (validados con el validador de dataviz) -----------------------------------------

/**
 * Rampa secuencial de un solo tono (rojo de marca), de claro a oscuro, para magnitudes continuas
 * (calendario). Luminosidad monótona y saltos visibles; el paso más claro puede fundirse con el
 * fondo porque significa «casi nada». El cero va aparte, en gris (no es «un poco»).
 */
export const RAMPA_SECUENCIAL = ["#fbe3e3", "#f6b3b3", "#ec7676", "#de2a2a", "#a81c1c"] as const;
/** Rampa ordinal (marcas discretas: casillas del mapa de árbol). El paso más claro supera 2:1 contra el blanco. */
export const RAMPA_ORDINAL = ["#ec7676", "#de2a2a", "#a81c1c", "#6f1111"] as const;
/** Texto legible sobre cada paso de las rampas (tinta sobre los claros, blanco sobre los oscuros). */
export const textoSobre = (fondo: string) => (["#fbe3e3", "#f6b3b3", "#ec7676"].includes(fondo) ? "#18181b" : "#ffffff");
/** Cascada: total, suma y resta (categóricos de la paleta del informe, en ese orden de la paleta). */
export const COLORES_CASCADA = { total: "#de2a2a", suma: "#2a78d6", resta: "#eda100" } as const;

// Requisitos de cada visualización ---------------------------------------------------------

export type Requisito = { mensaje: string; arreglo?: { texto: string; cambios: Partial<EstadoInforme> } };

const AVANZADAS = ["calendario", "arbol", "dispersion", "cascada", "embudo", "rfm"] as const;
export type TipoAvanzado = (typeof AVANZADAS)[number];
export const esAvanzada = (t: TipoVista): t is TipoAvanzado => (AVANZADAS as readonly string[]).includes(t);

/**
 * Si el informe no encaja con la visualización elegida, qué falta y (si se puede) el cambio que lo
 * arregla con un clic. null = se puede dibujar.
 */
export function requisitoVista(e: EstadoInforme, cat: Catalogo[string] | undefined): Requisito | null {
  const t = e.vista.tipo;
  if (!esAvanzada(t) || !cat) return null;
  const dims = e.dimensiones;
  const mets = e.metricas.filter((m) => cat.metricas[m]);
  const formatos = new Set(mets.map((m) => cat.metricas[m].formato));
  switch (t) {
    case "calendario":
      if (!cat.dimensiones.dia) return { mensaje: "Este conjunto de datos no tiene fechas por día." };
      if (dims.length !== 1 || dims[0] !== "dia")
        return {
          mensaje: "El mapa de calor de calendario reparte una métrica por días: necesita la dimensión Día y ninguna más.",
          arreglo: { texto: "Agrupar por día", cambios: { dimensiones: ["dia"] } },
        };
      if (!mets.length) return { mensaje: "Elige una métrica." };
      return null;
    case "cascada":
    case "embudo": {
      const nombre = t === "cascada" ? "La cascada" : "El embudo";
      if (dims.length)
        return {
          mensaje: `${nombre} usa los totales de cada métrica: quita las dimensiones.`,
          arreglo: { texto: "Quitar dimensiones", cambios: { dimensiones: [], orden: undefined } },
        };
      if (mets.length < 2) return { mensaje: `${nombre} necesita dos métricas o más, en orden.` };
      if (formatos.size > 1) return { mensaje: `${nombre} solo compara métricas de la misma unidad (por ejemplo, todo importes o todo recuentos).` };
      return null;
    }
    case "arbol": {
      const noTiempo = dims.filter((d) => cat.dimensiones[d] && !cat.dimensiones[d].tiempo);
      if (dims.length !== 1 || noTiempo.length !== 1)
        return {
          mensaje: "El mapa de árbol reparte un total entre los valores de UNA dimensión que no sea de tiempo (producto, país, segmento…).",
          ...(noTiempo.length
            ? { arreglo: { texto: `Usar solo ${cat.dimensiones[noTiempo[0]].nombre.toLowerCase()}`, cambios: { dimensiones: [noTiempo[0]] } } }
            : {}),
        };
      if (!mets.length) return { mensaje: "Elige una métrica." };
      if (!cat.metricas[mets[0]].sumable)
        return { mensaje: "El mapa de árbol reparte un total: la primera métrica tiene que ser una suma, no una media ni una tasa." };
      return null;
    }
    case "dispersion":
      if (dims.length !== 1) return { mensaje: "La dispersión dibuja un punto por cada valor de UNA dimensión (por ejemplo, un punto por producto)." };
      if (mets.length < 2) return { mensaje: "La dispersión necesita dos métricas: la primera va en el eje horizontal y la segunda en el vertical." };
      return null;
    case "rfm":
      if (e.conjunto !== "rfm")
        return {
          mensaje: "La cuadrícula RFM es del conjunto «Clientes RFM».",
          arreglo: {
            texto: "Abrir el análisis RFM",
            cambios: { conjunto: "rfm", metricas: ["clientes", "gasto"], dimensiones: ["r", "fm"], filtros: [], orden: undefined },
          },
        };
      if (dims.length !== 2 || !dims.includes("r") || !dims.includes("fm"))
        return {
          mensaje: "La cuadrícula RFM cruza la recencia (R) con la frecuencia y el valor (FM).",
          arreglo: { texto: "Cruzar R con FM", cambios: { dimensiones: ["r", "fm"], orden: undefined } },
        };
      if (!mets.length) return { mensaje: "Elige una métrica." };
      if (!cat.metricas[mets[0]].sumable)
        return { mensaje: "Cada segmento suma sus casillas: la primera métrica tiene que ser una suma (clientes, pedidos o gasto), no una media." };
      return null;
  }
}

// Calendario --------------------------------------------------------------------------------

export type SemanaCalendario = { inicio: string; dias: (string | null)[] };

/**
 * Semanas de lunes a domingo que cubren el periodo. Los días fuera del periodo quedan a null
 * (la rejilla no inventa días). `meses` marca la primera semana de cada mes para la etiqueta.
 */
export function semanasCalendario(desde: string, hasta: string): { semanas: SemanaCalendario[]; meses: { semana: number; mes: string }[] } {
  const isoDow = (f: string) => ((new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  let lunes = sumarDias(desde, 1 - isoDow(desde));
  const semanas: SemanaCalendario[] = [];
  const meses: { semana: number; mes: string }[] = [];
  let ultimoMes = "";
  while (lunes <= hasta) {
    const dias = Array.from({ length: 7 }, (_, k) => {
      const d = sumarDias(lunes, k);
      return d >= desde && d <= hasta ? d : null;
    });
    const primero = dias.find((d): d is string => d !== null)!;
    // Etiqueta de mes en la semana que contiene el día 1 (o la primera del periodo).
    const conUno = dias.find((d) => d?.endsWith("-01")) ?? (semanas.length === 0 ? primero : null);
    if (conUno && conUno.slice(0, 7) !== ultimoMes) {
      meses.push({ semana: semanas.length, mes: conUno.slice(0, 7) });
      ultimoMes = conUno.slice(0, 7);
    }
    semanas.push({ inicio: lunes, dias });
    lunes = sumarDias(lunes, 7);
  }
  // Un mes inicial de menos de 3 semanas no deja sitio a su etiqueta: se quita para no pisar la siguiente.
  if (meses.length > 1 && meses[1].semana - meses[0].semana < 3) meses.shift();
  return { semanas, meses };
}

/** Escalón de la rampa (0…pasos-1) o -1 para cero/nulo. Escalones lineales hasta el máximo. */
export function escalon(v: number | null, max: number, pasos: number = RAMPA_SECUENCIAL.length): number {
  if (v === null || v <= 0 || max <= 0) return -1;
  return Math.min(pasos - 1, Math.max(0, Math.ceil((v / max) * pasos) - 1));
}

// Cascada -----------------------------------------------------------------------------------

/** Métricas que son un subtotal (barra entera desde 0) y las que se restan aunque sean positivas. */
export const SUBTOTALES = new Set(["ventas_netas", "ventas_totales"]);
export const SE_RESTAN = new Set(["descuentos"]);

export type PasoCascada = { id: string; tipo: "total" | "suma" | "resta"; de: number; a: number; valor: number };

/**
 * De los totales a tramos: la primera métrica y los subtotales son barras enteras desde 0; el
 * resto se apila sobre el acumulado (hacia arriba si suma, hacia abajo si resta). Si un subtotal
 * no cuadra con el acumulado (métricas elegidas a mano), la barra muestra su propio valor y la
 * cuenta sigue desde él: nunca se maquilla un número.
 */
export function pasosCascada(ids: string[], totales: (number | null)[]): PasoCascada[] {
  let acumulado = 0;
  return ids.map((id, i) => {
    const v = totales[i] ?? 0;
    if (i === 0 || SUBTOTALES.has(id)) {
      acumulado = v;
      return { id, tipo: "total", de: 0, a: v, valor: v };
    }
    const delta = SE_RESTAN.has(id) ? -Math.abs(v) : v;
    const paso: PasoCascada = { id, tipo: delta < 0 ? "resta" : "suma", de: acumulado, a: acumulado + delta, valor: delta };
    acumulado += delta;
    return paso;
  });
}

// Mapa de árbol (algoritmo «squarified», Bruls, Huizing y van Wijk 2000) ------------------------

export type Casilla<T> = { item: T; x: number; y: number; ancho: number; alto: number };

/**
 * Reparte un rectángulo en casillas de área proporcional al valor, lo más cuadradas posible.
 * Los valores ≤ 0 se descartan (un área no puede ser negativa). Devuelve coordenadas en las mismas
 * unidades que el rectángulo.
 */
export function cuadricular<T>(items: { item: T; valor: number }[], ancho: number, alto: number): Casilla<T>[] {
  const lista = items.filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor);
  const total = lista.reduce((s, i) => s + i.valor, 0);
  if (!total || ancho <= 0 || alto <= 0) return [];
  const escalaArea = (ancho * alto) / total;
  const areas = lista.map((i) => ({ item: i.item, area: i.valor * escalaArea }));
  const salida: Casilla<T>[] = [];
  let x = 0,
    y = 0,
    w = ancho,
    h = alto;

  const peor = (fila: number[], lado: number) => {
    const s = fila.reduce((a, b) => a + b, 0);
    const max = Math.max(...fila);
    const min = Math.min(...fila);
    return Math.max((lado * lado * max) / (s * s), (s * s) / (lado * lado * min));
  };
  const colocar = (fila: typeof areas) => {
    const s = fila.reduce((a, b) => a + b.area, 0);
    if (w >= h) {
      // Columna a la izquierda.
      const anchoCol = s / h;
      let yy = y;
      for (const c of fila) {
        const altoC = c.area / anchoCol;
        salida.push({ item: c.item, x, y: yy, ancho: anchoCol, alto: altoC });
        yy += altoC;
      }
      x += anchoCol;
      w -= anchoCol;
    } else {
      const altoFila = s / w;
      let xx = x;
      for (const c of fila) {
        const anchoC = c.area / altoFila;
        salida.push({ item: c.item, x: xx, y, ancho: anchoC, alto: altoFila });
        xx += anchoC;
      }
      y += altoFila;
      h -= altoFila;
    }
  };

  let fila: typeof areas = [];
  for (const c of areas) {
    const lado = Math.min(w, h);
    if (
      fila.length === 0 ||
      peor(
        [...fila, c].map((f) => f.area),
        lado,
      ) <=
        peor(
          fila.map((f) => f.area),
          lado,
        )
    ) {
      fila.push(c);
    } else {
      colocar(fila);
      fila = [c];
    }
  }
  if (fila.length) colocar(fila);
  return salida;
}

/** Como mucho N casillas: las N-1 más grandes y el resto sumado en «Otros». */
export function conOtros<T extends { etiqueta: string; valor: number }>(items: T[], max: number, otros: (resto: T[]) => T): T[] {
  const positivos = items.filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor);
  if (positivos.length <= max) return positivos;
  return [...positivos.slice(0, max - 1), otros(positivos.slice(max - 1))];
}

// Cuadrícula RFM ----------------------------------------------------------------------------

/** Segmento de cada casilla R × FM (la misma regla que el SQL del conjunto «Clientes RFM»). */
export function segmentoRfm(r: number, fm: number): string {
  if (r >= 4 && fm >= 4) return "campeones";
  if (r >= 4 && fm >= 2) return "prometedores";
  if (r >= 4) return "nuevos";
  if (r === 3 && fm >= 4) return "leales";
  if (r === 3) return "necesitan_atencion";
  if (fm >= 4) return "en_riesgo";
  if (r === 2) return "a_punto_de_irse";
  return "perdidos";
}

export const QUE_HACER_RFM: Record<string, string> = {
  campeones: "Compran a menudo, gastan más y lo han hecho hace poco. Prémialos y pídeles reseñas.",
  leales: "Buenos clientes con algo de tiempo sin volver. Un adelanto o una novedad los trae.",
  prometedores: "Han comprado hace poco y van a más. Una segunda compra fácil los fideliza.",
  nuevos: "Su primera compra es reciente. Cuida la entrega y el primer contacto.",
  necesitan_atencion: "Ni muy recientes ni muy activos. Recuérdales lo que compraron.",
  en_riesgo: "Gastaban bien y hace tiempo que no vuelven. Escríbeles antes de perderlos.",
  a_punto_de_irse: "Poca actividad y cada vez más lejos. Una oferta clara o nada.",
  perdidos: "Hace mucho de su último pedido. No gastes mucho en recuperarlos.",
};
