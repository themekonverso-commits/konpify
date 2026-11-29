/**
 * Motor de informes (fase B): valida un informe contra el registro cerrado, lo compila a SQL
 * con parámetros y lo ejecuta con el periodo de comparación, los totales y los huecos de
 * tiempo rellenados con ceros.
 *
 * Es puro: no importa el cliente de base de datos. Quien lo llama le pasa un `Ejecutor`
 * (postgres.js en el panel, PGlite en las pruebas) que ya corre como el usuario, con RLS.
 */
import { z } from "zod";
import { cubetas, diasEntre, periodoComparacion } from "./fechas.ts";
import { CONJUNTOS, type Conjunto, type Dimension, type Formato, type IdConjunto } from "./registro.ts";

export { cubetas, diasEntre, periodoComparacion, sumarDias } from "./fechas.ts";

export type Ejecutor = (sql: string, parametros: unknown[]) => Promise<Record<string, unknown>[]>;

// Consulta --------------------------------------------------------------------------------

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Fecha no válida (AAAA-MM-DD)." }).refine((f) => {
    // Estricta: «2026-02-30» no se convierte en el 2 de marzo.
    const t = Date.parse(`${f}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === f;
  }, { error: "Fecha no válida." });

export const OPERADORES = ["es", "no_es", "contiene", "no_contiene", "vacio", "no_vacio"] as const;

const esquemaFiltro = z.object({
  dimension: z.string().max(60),
  operador: z.enum(OPERADORES),
  valores: z.array(z.string().max(200)).max(50).default([]),
});

export const esquemaConsulta = z
  .object({
    conjunto: z.enum(Object.keys(CONJUNTOS) as [IdConjunto, ...IdConjunto[]], { error: "Conjunto de datos no válido." }),
    metricas: z.array(z.string().max(60)).min(1, { error: "Elige al menos una métrica." }).max(15, { error: "Como mucho 15 métricas." }),
    dimensiones: z.array(z.string().max(60)).max(3, { error: "Como mucho 3 dimensiones." }).default([]),
    filtros: z.array(esquemaFiltro).max(10, { error: "Como mucho 10 filtros." }).default([]),
    desde: fecha,
    hasta: fecha,
    comparar: z.union([z.enum(["no", "periodo_anterior", "ano_anterior"]), z.object({ desde: fecha, hasta: fecha })]).default("no"),
    orden: z.object({ campo: z.string().max(60), dir: z.enum(["asc", "desc"]) }).optional(),
    limite: z.number().int().min(1).max(1000).default(100),
  })
  .superRefine((c, ctx) => {
    const conjunto: Conjunto = CONJUNTOS[c.conjunto];
    const error = (message: string) => ctx.addIssue({ code: "custom", message });
    for (const m of c.metricas) if (!(m in conjunto.metricas)) error(`La métrica «${m}» no existe en ${conjunto.nombre}.`);
    for (const d of c.dimensiones) if (!(d in conjunto.dimensiones)) error(`La dimensión «${d}» no existe en ${conjunto.nombre}.`);
    for (const f of c.filtros) {
      if (!(f.dimension in conjunto.dimensiones)) error(`No se puede filtrar por «${f.dimension}».`);
      if (["es", "no_es", "contiene", "no_contiene"].includes(f.operador) && f.valores.length === 0) error("El filtro necesita al menos un valor.");
    }
    if (new Set(c.metricas).size !== c.metricas.length || new Set(c.dimensiones).size !== c.dimensiones.length) error("Hay métricas o dimensiones repetidas.");
    const tiempos = c.dimensiones.filter((d) => conjunto.dimensiones[d]?.tiempo);
    if (tiempos.length > 1) error("Solo una dimensión de tiempo por informe.");
    if (c.hasta < c.desde) error("La fecha final es anterior a la inicial.");
    const dias = diasEntre(c.desde, c.hasta) + 1;
    if (dias > 731) error("El rango máximo es de 2 años.");
    if (tiempos[0] === "hora" && dias > 31) error("Por horas, como mucho 31 días.");
    if (typeof c.comparar === "object") {
      if (c.comparar.hasta < c.comparar.desde) error("La fecha final de la comparación es anterior a la inicial.");
      if (diasEntre(c.comparar.desde, c.comparar.hasta) + 1 > 731) error("El rango máximo de la comparación es de 2 años.");
    }
    if (c.orden && !c.metricas.includes(c.orden.campo) && !c.dimensiones.includes(c.orden.campo)) error("Solo se puede ordenar por una métrica o dimensión del informe.");
  });

export type Consulta = z.infer<typeof esquemaConsulta>;
export type ConsultaEntrada = z.input<typeof esquemaConsulta>;

// Compilador -----------------------------------------------------------------------------

/** Escapa los comodines de ILIKE: el usuario busca texto, no patrones. */
const literalLike = (v: string) => `%${v.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export type Compilado = { sql: string; parametros: unknown[] };

/**
 * SQL de un periodo. Con `agrupar` devuelve una fila por combinación de dimensiones (d0, d1…);
 * sin él, una sola fila con los totales. Las métricas salen como m0, m1…
 */
export function compilar(c: Consulta, periodo: { desde: string; hasta: string }, tienda: string, zona: string, { agrupar = true, limite }: { agrupar?: boolean; limite?: number } = {}): Compilado {
  const conjunto: Conjunto = CONJUNTOS[c.conjunto];
  const parametros: unknown[] = [tienda, periodo.desde, periodo.hasta, zona];
  const p = (v: unknown) => {
    parametros.push(v);
    return `$${parametros.length}`;
  };

  const dims = agrupar ? c.dimensiones.map((d) => conjunto.dimensiones[d]) : [];
  const select = [...dims.map((d, i) => `(${d.sql})::text as d${i}`), ...c.metricas.map((m, i) => `${conjunto.metricas[m].sql} as m${i}`)];

  const where = ["fecha >= ($2::date)::timestamp at time zone $4", "fecha < (($3::date + 1)::timestamp at time zone $4)"];
  for (const f of c.filtros) {
    const e = `(${conjunto.dimensiones[f.dimension].sql})::text`;
    const lista = () => p(JSON.stringify(f.valores));
    if (f.operador === "es") where.push(`${e} in (select jsonb_array_elements_text(${lista()}::text::jsonb))`);
    if (f.operador === "no_es") where.push(`(${e} is null or ${e} not in (select jsonb_array_elements_text(${lista()}::text::jsonb)))`);
    if (f.operador === "contiene" || f.operador === "no_contiene") {
      const patrones = p(JSON.stringify(f.valores.map(literalLike)));
      const hay = `exists (select 1 from jsonb_array_elements_text(${patrones}::text::jsonb) v where ${e} ilike v)`;
      where.push(f.operador === "contiene" ? hay : `(${e} is null or not ${hay})`);
    }
    if (f.operador === "vacio") where.push(`${e} is null`);
    if (f.operador === "no_vacio") where.push(`${e} is not null`);
  }

  let sql = `select ${select.join(", ")}\nfrom (${conjunto.base}\n) as base\nwhere ${where.join("\n  and ")}`;
  if (dims.length) {
    sql += `\ngroup by ${dims.map((_, i) => i + 1).join(", ")}`;
    const tiempo = c.dimensiones.findIndex((d) => conjunto.dimensiones[d].tiempo);
    const orden: string[] = [];
    if (c.orden) {
      const i = c.dimensiones.indexOf(c.orden.campo);
      orden.push(`${i >= 0 ? `d${i}` : `m${c.metricas.indexOf(c.orden.campo)}`} ${c.orden.dir} nulls last`);
    } else if (tiempo >= 0) orden.push(`d${tiempo} asc`);
    else orden.push("m0 desc nulls last");
    orden.push(...dims.map((_, i) => `d${i} asc nulls last`));
    sql += `\norder by ${orden.join(", ")}`;
    if (limite) sql += `\nlimit ${p(limite)}`;
  }
  return { sql, parametros };
}

// Ejecución ------------------------------------------------------------------------------

export type Columna = { id: string; nombre: string; tipo: "dimension" | "metrica"; formato?: Formato; formula?: string; descripcion?: string };
export type Valor = { valor: string | null; etiqueta: string };
export type Fila = { dimensiones: Valor[]; valores: (number | null)[]; comparacion: (number | null)[] | null; dimensionesComparacion: Valor[] | null };
export type Resultado = {
  columnas: Columna[];
  filas: Fila[];
  totales: (number | null)[];
  totalesComparacion: (number | null)[] | null;
  periodo: { desde: string; hasta: string };
  comparacion: { desde: string; hasta: string } | null;
  truncado: boolean;
  /** Si la primera dimensión es de tiempo: todas sus cubetas del periodo (para el eje de la gráfica). */
  ejeTiempo: Valor[] | null;
};

const ms = (f: string) => Date.parse(`${f}T00:00:00Z`);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Medias y cocientes (avg o división con nullif): sin datos no valen 0. */
export const esCociente = (sql: string) => /^\s*avg\(/.test(sql) || sql.includes("nullif(");

const paises = new Intl.DisplayNames(["es"], { type: "region" });
const DIAS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const fmtDia = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtMes = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });

/** Texto que se enseña para un valor de dimensión. */
export function etiquetaValor(d: Dimension, valor: string | null): string {
  if (valor === null) return d.vacio ?? "Sin valor";
  if (d.etiquetas?.[valor]) return d.etiquetas[valor];
  if (d.pais) return paises.of(valor) ?? valor;
  switch (d.tiempo) {
    case "dia":
      return fmtDia.format(new Date(ms(valor)));
    case "semana":
      return `Semana del ${fmtDia.format(new Date(ms(valor)))}`;
    case "mes":
      return fmtMes.format(new Date(ms(`${valor}-01`)));
    case "trimestre":
      return valor.replace("-T", " · T");
    case "hora":
      return `${fmtDia.format(new Date(ms(valor.slice(0, 10))))}, ${valor.slice(11)}`;
    case "hora_del_dia":
      return `${valor}:00`;
    case "dia_de_la_semana":
      return DIAS[Number(valor)] ?? valor;
    default:
      return valor;
  }
}

/** Ejecuta un informe ya validado (usa `esquemaConsulta.parse` antes). */
export async function ejecutar(c: Consulta, contexto: { tienda: string; zona: string }, ejecutor: Ejecutor): Promise<Resultado> {
  const conjunto: Conjunto = CONJUNTOS[c.conjunto];
  const periodo = { desde: c.desde, hasta: c.hasta };
  const comparacion = periodoComparacion(c);
  const dims = c.dimensiones.map((d) => conjunto.dimensiones[d]);
  const iTiempo = dims.findIndex((d) => d.tiempo);
  const tipoTiempo = iTiempo >= 0 ? dims[iTiempo].tiempo! : null;
  // Serie de tiempo pura: se rellenan los huecos y no hay límite (ya lo acota el rango).
  const serie = dims.length === 1 && tipoTiempo !== null;
  const limite = serie ? undefined : c.limite + 1;

  const correr = (q: Compilado) => ejecutor(q.sql, q.parametros);
  const [filasSql, totalesSql, filasComp, totalesComp] = await Promise.all([
    dims.length ? correr(compilar(c, periodo, contexto.tienda, contexto.zona, { limite })) : Promise.resolve([]),
    correr(compilar(c, periodo, contexto.tienda, contexto.zona, { agrupar: false })),
    comparacion && dims.length ? correr(compilar(c, comparacion, contexto.tienda, contexto.zona, { limite: serie ? undefined : 5000 })) : Promise.resolve([]),
    comparacion ? correr(compilar(c, comparacion, contexto.tienda, contexto.zona, { agrupar: false })) : Promise.resolve(null),
  ]);

  // Sin datos, una suma o un recuento valen 0; una media o un cociente no existen («—»).
  const sinDatos = c.metricas.map((m) => (esCociente(conjunto.metricas[m].sql) ? null : 0));
  const valores = (r: Record<string, unknown>) => c.metricas.map((_, i) => num(r[`m${i}`]) ?? sinDatos[i]);
  const claves = (r: Record<string, unknown>) => dims.map((_, i) => (r[`d${i}`] ?? null) as string | null);
  const ceros = () => [...sinDatos];

  // Cubetas de tiempo de cada periodo: la comparación se alinea por posición (día 1 con día 1…).
  const cubetasActual = tipoTiempo ? cubetas(tipoTiempo, periodo.desde, periodo.hasta) : [];
  const cubetasComp = tipoTiempo && comparacion ? cubetas(tipoTiempo, comparacion.desde, comparacion.hasta) : [];
  const alinear = (k: (string | null)[], lista: string[]) => k.map((v, i) => (i === iTiempo ? String(lista.indexOf(v ?? "")) : v));

  let filas = filasSql.map((r) => ({ k: claves(r), v: valores(r) }));
  let truncado = false;
  if (serie) {
    const porClave = new Map(filas.map((f) => [f.k[0], f.v]));
    filas = cubetasActual.map((cub) => ({ k: [cub], v: porClave.get(cub) ?? ceros() }));
    if (c.orden && c.orden.campo !== c.dimensiones[0]) {
      const i = c.metricas.indexOf(c.orden.campo);
      const s = c.orden.dir === "asc" ? 1 : -1;
      filas.sort((a, b) => ((a.v[i] ?? -Infinity) - (b.v[i] ?? -Infinity)) * s);
    } else if (c.orden?.dir === "desc") filas.reverse();
  } else if (filas.length > c.limite) {
    filas = filas.slice(0, c.limite);
    truncado = true;
  }

  const comp = new Map<string, { k: (string | null)[]; v: (number | null)[] }>();
  for (const r of filasComp) {
    const k = claves(r);
    comp.set(JSON.stringify(tipoTiempo ? alinear(k, cubetasComp) : k), { k, v: valores(r) });
  }

  return {
    columnas: [
      ...c.dimensiones.map((id) => ({ id, nombre: conjunto.dimensiones[id].nombre, tipo: "dimension" as const })),
      ...c.metricas.map((id) => {
        const m = conjunto.metricas[id];
        return { id, nombre: m.nombre, tipo: "metrica" as const, formato: m.formato, formula: m.formula, descripcion: m.descripcion };
      }),
    ],
    filas: filas.map((f) => {
      const clave = JSON.stringify(tipoTiempo ? alinear(f.k, cubetasActual) : f.k);
      const otra = comparacion ? comp.get(clave) : undefined;
      let kComp: (string | null)[] | null = otra?.k ?? null;
      // En series, la cubeta equivalente existe aunque no tenga datos.
      if (comparacion && !kComp && tipoTiempo) {
        const i = cubetasActual.indexOf(f.k[iTiempo] ?? "");
        const equivalente = cubetasComp[i];
        if (equivalente !== undefined) kComp = f.k.map((v, j) => (j === iTiempo ? equivalente : v));
      }
      return {
        dimensiones: f.k.map((v, i) => ({ valor: v, etiqueta: etiquetaValor(dims[i], v) })),
        valores: f.v,
        comparacion: comparacion ? (otra?.v ?? ceros()) : null,
        dimensionesComparacion: kComp ? kComp.map((v, i) => ({ valor: v, etiqueta: etiquetaValor(dims[i], v) })) : null,
      };
    }),
    totales: valores(totalesSql[0] ?? {}),
    totalesComparacion: totalesComp ? valores(totalesComp[0] ?? {}) : null,
    periodo,
    comparacion,
    truncado,
    ejeTiempo: iTiempo === 0 ? cubetasActual.map((v) => ({ valor: v, etiqueta: etiquetaValor(dims[0], v) })) : null,
  };
}
