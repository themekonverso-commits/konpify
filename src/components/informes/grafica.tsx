"use client";

import { useRef, useState } from "react";
import type { Formato } from "@/lib/informes/registro";
import { COLOR_COMPARACION, escala, formatear, type DatosGrafica, type ModoBarras, type Serie } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";

/**
 * Gráficas del informe (línea, áreas, barras verticales y horizontales: simples, agrupadas o
 * apiladas). Sin librerías: SVG estirado para las líneas (grosor fijo con vector-effect) y HTML en
 * porcentajes para barras, ejes y tooltip, así que se pinta igual en el servidor y a cualquier ancho.
 * Un solo eje Y con el 0 dentro (las devoluciones son negativas). La tabla del informe hace de vista
 * accesible de los mismos datos.
 */

const ALTO_POR_DEFECTO = 260;
const ANCHO = 1000;

type Props = {
  datos: DatosGrafica;
  tipo: "linea" | "area" | "barras" | "barras_h";
  modo: ModoBarras;
  comparacion: boolean;
  leyenda: boolean;
  moneda: string;
  idioma: string;
  etiquetaActual: string;
  etiquetaComparacion: string | null;
  /** Alto de la zona de la gráfica en px (las tarjetas del panel usan menos). */
  alto?: number;
};

export function Grafica(entrada: Props) {
  // En barras simples solo se dibuja la primera serie: la leyenda y el resto, igual.
  const simple = (entrada.tipo === "barras" || entrada.tipo === "barras_h") && entrada.modo === "simple";
  const p = simple ? { ...entrada, datos: { ...entrada.datos, series: entrada.datos.series.slice(0, 1) } } : entrada;
  const conComparacion = p.comparacion && p.datos.series.length === 1 && p.datos.series[0].comparacion !== null;
  const fmt = (v: number | null, compacto = false) => formatear(v, p.datos.formato, p.moneda, p.idioma, compacto);
  const leyendaItems = conComparacion
    ? [
        { nombre: p.etiquetaActual, color: p.datos.series[0].color, punteada: false },
        { nombre: p.etiquetaComparacion ?? "Periodo anterior", color: COLOR_COMPARACION, punteada: true },
      ]
    : p.datos.series.map((s) => ({ nombre: s.nombre, color: s.color, punteada: false }));

  return (
    <figure className="m-0">
      {p.tipo === "barras_h" ? (
        <BarrasHorizontales {...p} conComparacion={conComparacion} fmt={fmt} />
      ) : (
        <GraficaXY {...p} conComparacion={conComparacion} fmt={fmt} />
      )}
      {p.leyenda && leyendaItems.length > 1 && (
        <figcaption className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
          {leyendaItems.map((l) => (
            <span key={l.nombre} className="flex items-center gap-2">
              <span aria-hidden className={cn("w-4", l.punteada ? "border-t-2 border-dotted" : "h-2.5 rounded-sm")} style={l.punteada ? { borderColor: l.color } : { background: l.color }} />
              {l.nombre}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

type Interna = Props & { conComparacion: boolean; fmt: (v: number | null, compacto?: boolean) => string };

/** Valores apilados: positivos hacia arriba y negativos hacia abajo, cada uno desde su base. */
function apilar(series: Serie[], n: number) {
  const pos = new Array(n).fill(0);
  const neg = new Array(n).fill(0);
  return series.map((s) =>
    s.valores.map((v, i) => {
      const x = v ?? 0;
      if (x >= 0) {
        const r = { de: pos[i], a: pos[i] + x };
        pos[i] += x;
        return r;
      }
      const r = { de: neg[i], a: neg[i] + x };
      neg[i] += x;
      return r;
    }),
  );
}

function rangoValores(p: Interna) {
  const { series } = p.datos;
  const n = p.datos.categorias.length;
  if (p.tipo === "barras" && p.modo === "apilada" && series.length > 1) {
    const tramos = apilar(series, n).flat();
    return { min: Math.min(0, ...tramos.map((t) => t.a)), max: Math.max(0, ...tramos.map((t) => t.a)) };
  }
  const todos = series.flatMap((s) => (p.tipo === "barras" && p.modo === "simple" && s !== series[0] ? [] : s.valores));
  if (p.conComparacion) todos.push(...(series[0].comparacion ?? []));
  const v = todos.filter((x): x is number => x !== null);
  return { min: Math.min(0, ...v), max: Math.max(0, ...v) };
}

function trazado(puntos: [number, number][]) {
  return puntos.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}

function GraficaXY(p: Interna) {
  const ALTO = p.alto ?? ALTO_POR_DEFECTO;
  const zona = useRef<HTMLDivElement>(null);
  const [activo, setActivo] = useState<number | null>(null);
  const { categorias } = p.datos;
  const n = categorias.length;
  const barras = p.tipo === "barras";
  const series = barras && p.modo === "simple" ? p.datos.series.slice(0, 1) : p.datos.series;
  const { min, max } = rangoValores(p);
  const esc = escala(min, max);
  const py = (v: number) => ALTO - ((v - esc.min) / (esc.max - esc.min)) * ALTO;
  const cero = py(0);
  // Líneas: de borde a borde. Barras: cada categoría en su banda.
  const px = (i: number) => (barras ? ((i + 0.5) / n) * 100 : n <= 1 ? 50 : (i / (n - 1)) * 100);
  const vx = (i: number) => (px(i) / 100) * ANCHO;
  const cada = Math.max(1, Math.ceil(n / 7));

  const alMover = (clientX: number) => {
    const el = zona.current;
    if (!el || n === 0) return;
    const r = el.getBoundingClientRect();
    const f = (clientX - r.left) / r.width;
    const i = barras ? Math.floor(f * n) : Math.round(f * (n - 1));
    setActivo(Math.min(n - 1, Math.max(0, i)));
  };

  const pilas = barras && p.modo === "apilada" && series.length > 1 ? apilar(series, n) : null;
  // Barras agrupadas: cada serie (y la comparación) con su hueco dentro de la banda.
  const grupos = barras && !pilas ? series.length + (p.conComparacion ? 1 : 0) : 1;
  const banda = 100 / Math.max(1, n);
  const interior = banda * 0.72;
  const anchoBarra = interior / grupos;

  return (
    <div className="flex">
      <div aria-hidden className="relative mr-3 w-14 shrink-0" style={{ height: ALTO }}>
        {esc.marcas.map((v) => (
          <span key={v} className="cifras absolute right-0 -translate-y-1/2 whitespace-nowrap text-[12px] text-muted-foreground" style={{ top: py(v) }}>
            {p.fmt(v, true)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          ref={zona}
          className="relative touch-pan-y select-none"
          style={{ height: ALTO }}
          onPointerMove={(e) => alMover(e.clientX)}
          onPointerDown={(e) => alMover(e.clientX)}
          onPointerLeave={() => setActivo(null)}
        >
          {esc.marcas.map((v) => (
            <div key={v} aria-hidden className={cn("absolute inset-x-0 border-t", v === 0 ? "border-muted-foreground/50" : "border-border")} style={{ top: py(v) }} />
          ))}

          {barras && activo !== null && (
            <div aria-hidden className="absolute inset-y-0 bg-muted/60" style={{ left: `${activo * banda}%`, width: `${banda}%` }} />
          )}

          {barras ? (
            <div aria-hidden className="absolute inset-0">
              {categorias.map((_, i) => {
                const inicio = i * banda + (banda - interior) / 2;
                if (pilas) {
                  return series.map((s, k) => {
                    const t = pilas[k][i];
                    if (t.a === t.de) return null;
                    const arriba = Math.max(t.de, t.a);
                    const abajo = Math.min(t.de, t.a);
                    // El extremo redondeado solo en el último tramo de cada lado (el que toca el dato).
                    const ultimoPos = t.a > 0 && !pilas.slice(k + 1).some((o) => o[i].a > o[i].de);
                    const ultimoNeg = t.a < 0 && !pilas.slice(k + 1).some((o) => o[i].a < o[i].de);
                    return (
                      <div
                        key={`${i}-${s.id}`}
                        className="absolute"
                        style={{
                          left: `${inicio}%`,
                          width: `${interior}%`,
                          top: py(arriba),
                          height: Math.max(0, py(abajo) - py(arriba)),
                          background: s.color,
                          // 2 px de superficie entre tramos.
                          boxShadow: "inset 0 -2px 0 var(--card)",
                          borderRadius: ultimoPos ? "4px 4px 0 0" : ultimoNeg ? "0 0 4px 4px" : 0,
                        }}
                      />
                    );
                  });
                }
                const barrasCat = series.map((s) => ({ v: s.valores[i], color: s.color, id: s.id }));
                if (p.conComparacion) barrasCat.push({ v: series[0].comparacion?.[i] ?? null, color: COLOR_COMPARACION, id: "__comp" });
                return barrasCat.map((b, k) => {
                  if (b.v === null || b.v === 0) return null;
                  const positivo = b.v > 0;
                  return (
                    <div
                      key={`${i}-${b.id}`}
                      className="absolute"
                      style={{
                        left: `calc(${inicio + k * anchoBarra}% + 1px)`,
                        width: `calc(${anchoBarra}% - 2px)`,
                        top: positivo ? py(b.v) : cero,
                        height: Math.abs(py(b.v) - cero),
                        background: b.color,
                        borderRadius: positivo ? "4px 4px 0 0" : "0 0 4px 4px",
                      }}
                    />
                  );
                });
              })}
            </div>
          ) : (
            <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none">
              {p.conComparacion && (
                <path
                  d={trazado((series[0].comparacion ?? []).map((v, i) => [vx(i), py(v ?? 0)]))}
                  fill="none"
                  stroke={COLOR_COMPARACION}
                  strokeWidth={2}
                  strokeDasharray="2 5"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {series.map((s) => {
                const puntos = s.valores.map((v, i) => [vx(i), py(v ?? 0)] as [number, number]);
                return (
                  <g key={s.id}>
                    {p.tipo === "area" && n > 1 && (
                      <path d={`${trazado(puntos)} L${vx(n - 1)},${cero} L${vx(0)},${cero} Z`} fill={s.color} fillOpacity={series.length > 1 ? 0.1 : 0.14} stroke="none" />
                    )}
                    <path d={trazado(puntos)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </svg>
          )}

          {!barras && n === 1 && activo === null && series.map((s) => <Punto key={s.id} x={50} y={py(s.valores[0] ?? 0)} color={s.color} />)}

          {activo !== null && (
            <>
              {!barras && (
                <>
                  <div aria-hidden className="absolute inset-y-0 border-l border-dashed border-muted-foreground/60" style={{ left: `${px(activo)}%` }} />
                  {p.conComparacion && <Punto x={px(activo)} y={py(series[0].comparacion?.[activo] ?? 0)} color={COLOR_COMPARACION} />}
                  {series.map((s) => (
                    <Punto key={s.id} x={px(activo)} y={py(s.valores[activo] ?? 0)} color={s.color} />
                  ))}
                </>
              )}
              <Tooltip p={p} series={series} i={activo} x={px(activo)} />
            </>
          )}
        </div>

        <div aria-hidden className="relative mt-2 h-4 text-[12px] text-muted-foreground">
          {categorias.map((c, i) =>
            (i % cada === 0 && (i === n - 1 || n - 1 - i >= cada * 0.75)) || i === n - 1 ? (
              <span
                key={i}
                className="absolute whitespace-nowrap"
                style={{ left: `${px(i)}%`, transform: !barras && n > 1 && i === 0 ? "none" : !barras && n > 1 && i === n - 1 ? "translateX(-100%)" : "translateX(-50%)" }}
              >
                {sinAno(c.etiqueta)}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </div>
  );
}

/** En el eje, «29 nov 2026» → «29 nov» (el año ya está en el título). */
const sinAno = (t: string) => t.replace(/^(\d{1,2} \p{L}+\.?) \d{4}$/u, "$1");

function Tooltip({ p, series, i, x }: { p: Interna; series: Serie[]; i: number; x: number }) {
  const c = p.datos.categorias[i];
  const filas = series.map((s) => ({ nombre: series.length > 1 ? s.nombre : c.etiqueta, color: s.color, v: s.valores[i], punteada: false }));
  if (p.conComparacion) filas.push({ nombre: c.etiquetaComparacion ?? "Periodo anterior", color: COLOR_COMPARACION, v: series[0].comparacion?.[i] ?? null, punteada: true });
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-1 z-10 w-max max-w-[280px] rounded-lg border bg-popover px-3 py-2 text-[12px] shadow-md"
      style={x > 50 ? { right: `calc(${100 - x}% + 12px)` } : { left: `calc(${x}% + 12px)` }}
    >
      {series.length > 1 && <p className="mb-1 font-medium">{c.etiqueta}</p>}
      {filas.map((f) => (
        <p key={f.nombre} className="mt-0.5 flex items-center gap-2">
          <span aria-hidden className={cn("w-3 shrink-0", f.punteada ? "border-t-2 border-dotted" : "h-2 rounded-sm")} style={f.punteada ? { borderColor: f.color } : { background: f.color }} />
          <span className="truncate text-muted-foreground">{f.nombre}</span>
          <span className="cifras ml-auto pl-3 font-semibold">{p.fmt(f.v)}</span>
        </p>
      ))}
    </div>
  );
}

function Punto({ x, y, color }: { x: number; y: number; color: string }) {
  return <span aria-hidden className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card" style={{ left: `${x}%`, top: y, background: color }} />;
}

const MAX_FILAS_H = 25;

/** Barras horizontales en HTML: una fila por categoría, con su etiqueta legible. */
function BarrasHorizontales(p: Interna) {
  const [activo, setActivo] = useState<number | null>(null);
  const n = Math.min(p.datos.categorias.length, MAX_FILAS_H);
  const series = p.modo === "simple" ? p.datos.series.slice(0, 1) : p.datos.series;
  const datos = { ...p.datos, series };
  const { min, max } = rangoValores({ ...p, datos, tipo: "barras" });
  const esc = escala(min, max);
  const pos = (v: number) => ((v - esc.min) / (esc.max - esc.min)) * 100;
  const cero = pos(0);
  const pilas = p.modo === "apilada" && series.length > 1 ? apilar(series, p.datos.categorias.length) : null;

  return (
    <div className="grid gap-1">
      {p.datos.categorias.slice(0, n).map((c, i) => {
        const barras = pilas
          ? series.map((s, k) => ({ de: pilas[k][i].de, a: pilas[k][i].a, color: s.color, id: s.id }))
          : [
              ...series.map((s) => ({ de: 0, a: s.valores[i] ?? 0, color: s.color, id: s.id })),
              ...(p.conComparacion ? [{ de: 0, a: series[0].comparacion?.[i] ?? 0, color: COLOR_COMPARACION, id: "__comp" }] : []),
            ];
        const alto = pilas ? 18 : Math.max(8, 22 / barras.length);
        return (
          <div
            key={i}
            className={cn("grid grid-cols-[minmax(0,10rem)_1fr] items-center gap-3 rounded-md px-1 py-1", activo === i && "bg-muted/60")}
            onPointerEnter={() => setActivo(i)}
            onPointerLeave={() => setActivo(null)}
          >
            <span className="truncate text-[13px]" title={c.etiqueta}>
              {c.etiqueta}
            </span>
            <div className="relative">
              <div className={cn(pilas ? "relative h-[18px]" : "grid gap-0.5")}>
                {barras.map((b, k) => {
                  const izq = pos(Math.min(b.de, b.a));
                  const ancho = Math.abs(pos(b.a) - pos(b.de));
                  const negativo = b.a < b.de;
                  const final = pilas ? !barras.slice(k + 1).some((o) => (negativo ? o.a < o.de : o.a > o.de)) : true;
                  return (
                    <div key={b.id} className={cn(pilas ? "absolute inset-y-0" : "relative")} style={{ height: pilas ? undefined : alto }}>
                      <div
                        className={cn(!pilas && "absolute inset-y-0")}
                        style={{
                          position: pilas ? "absolute" : undefined,
                          top: 0,
                          bottom: 0,
                          left: `${izq}%`,
                          width: `${ancho}%`,
                          background: b.color,
                          boxShadow: pilas ? "inset -2px 0 0 var(--card)" : undefined,
                          borderRadius: final ? (negativo ? "4px 0 0 4px" : "0 4px 4px 0") : 0,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              <span aria-hidden className="absolute inset-y-0 border-l border-muted-foreground/50" style={{ left: `${cero}%` }} />
              {activo === i && (
                <div role="status" className="pointer-events-none absolute -top-1 right-0 z-10 w-max -translate-y-full rounded-lg border bg-popover px-3 py-2 text-[12px] shadow-md">
                  {series.map((s) => (
                    <p key={s.id} className="flex items-center gap-2">
                      <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: s.color }} />
                      <span className="text-muted-foreground">{series.length > 1 ? s.nombre : c.etiqueta}</span>
                      <span className="cifras ml-auto pl-3 font-semibold">{p.fmt(s.valores[i])}</span>
                    </p>
                  ))}
                  {p.conComparacion && (
                    <p className="flex items-center gap-2">
                      <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: COLOR_COMPARACION }} />
                      <span className="text-muted-foreground">{c.etiquetaComparacion ?? "Periodo anterior"}</span>
                      <span className="cifras ml-auto pl-3 font-semibold">{p.fmt(series[0].comparacion?.[i] ?? null)}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
      {p.datos.categorias.length > n && <p className="mt-1 text-[12px] text-muted-foreground">La gráfica muestra las {n} primeras filas; la tabla, todas.</p>}
      <div aria-hidden className="relative ml-[calc(min(10rem,40%)+0.75rem)] mt-1 h-4 text-[12px] text-muted-foreground">
        {esc.marcas.map((v) => (
          <span key={v} className="cifras absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${pos(v)}%` }}>
            {p.fmt(v, true)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Cifras destacadas: el total de cada métrica con su variación. */
export function Cifras({ metricas, totales, totalesComparacion, moneda, idioma, variacionDe }: {
  metricas: { id: string; nombre: string; formato?: Formato; formula?: string }[];
  totales: (number | null)[];
  totalesComparacion: (number | null)[] | null;
  moneda: string;
  idioma: string;
  variacionDe: (a: number | null, b: number | null) => { texto: string; sube: boolean | null } | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {metricas.map((m, i) => {
        const v = totalesComparacion ? variacionDe(totales[i], totalesComparacion[i]) : null;
        return (
          <div key={m.id} className={cn("rounded-lg border p-4", i === 0 && "sm:col-span-2 lg:col-span-1")}>
            <p className="text-[13px] font-medium text-muted-foreground" title={m.formula}>
              {m.nombre}
            </p>
            <p className={cn("cifras mt-1 font-semibold tracking-tight", i === 0 ? "text-3xl" : "text-2xl")}>{formatear(totales[i], m.formato, moneda, idioma)}</p>
            {totalesComparacion && (
              <p className="cifras mt-1 text-[12px] text-muted-foreground">
                {v ? `${v.texto} · ` : ""}antes {formatear(totalesComparacion[i], m.formato, moneda, idioma)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Lista por dimensión: cada valor con su cifra y una barra proporcional (primera métrica). */
export function ListaDimension({ filas, formato, moneda, idioma }: { filas: { etiqueta: string; valor: number | null }[]; formato?: Formato; moneda: string; idioma: string }) {
  const max = Math.max(1e-9, ...filas.map((f) => Math.abs(f.valor ?? 0)));
  return (
    <ul className="grid gap-2.5">
      {filas.slice(0, MAX_FILAS_H).map((f, i) => (
        <li key={i} className="grid gap-1">
          <span className="flex justify-between gap-3 text-[13px]">
            <span className="truncate">{f.etiqueta}</span>
            <span className="cifras text-muted-foreground">{formatear(f.valor, formato, moneda, idioma)}</span>
          </span>
          <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${(Math.abs(f.valor ?? 0) / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
