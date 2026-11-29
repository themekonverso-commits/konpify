"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  COLORES_CASCADA,
  QUE_HACER_RFM,
  RAMPA_ORDINAL,
  RAMPA_SECUENCIAL,
  conOtros,
  cuadricular,
  escalon,
  pasosCascada,
  segmentoRfm,
  semanasCalendario,
  textoSobre,
} from "@/lib/informes/avanzadas";
import type { Resultado } from "@/lib/informes/motor";
import type { Formato } from "@/lib/informes/registro";
import { enMinuscula, escala, formatear, textoFecha, variacion } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";

/**
 * Visualizaciones avanzadas del informe (fase G). Sin librerías: HTML en porcentajes (se pinta
 * igual en el servidor y a cualquier ancho) y la geometría pura de src/lib/informes/avanzadas.ts.
 * Cada una lleva su leyenda o sus etiquetas, y la tabla del informe sigue debajo como vista
 * accesible de los mismos datos. Si el resultado aún es el de la consulta anterior (cargando),
 * no dibujan nada en lugar de dibujar algo equivocado.
 */

type Comun = { r: Resultado; moneda: string; idioma: string };

const metricas = (r: Resultado) => r.columnas.filter((c) => c.tipo === "metrica");
const dimensiones = (r: Resultado) => r.columnas.filter((c) => c.tipo === "dimension");

/** Globo de ayuda dentro de una zona relativa, a un lado del puntero para no taparlo. */
function Globo({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-20 w-max max-w-[260px] rounded-lg border bg-popover px-3 py-2 text-[12px] shadow-md"
      style={{ top: Math.max(0, y - 8), ...(x > 55 ? { right: `calc(${100 - x}% + 14px)` } : { left: `calc(${x}% + 14px)` }), transform: "translateY(-100%)" }}
    >
      {children}
    </div>
  );
}

function Fila({ nombre, valor, color }: { nombre: string; valor: string; color?: string }) {
  return (
    <p className="mt-0.5 flex items-center gap-2">
      {color && <span aria-hidden className="h-2 w-3 shrink-0 rounded-sm" style={{ background: color }} />}
      <span className="text-muted-foreground">{nombre}</span>
      <span className="cifras ml-auto pl-3 font-semibold">{valor}</span>
    </p>
  );
}

function LeyendaRampa({ max, formato, moneda, idioma, cero }: { max: number; formato?: Formato; moneda: string; idioma: string; cero: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-[12px] text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-3 rounded-[3px] bg-muted ring-1 ring-border ring-inset" /> {cero}
      </span>
      <span className="flex items-center gap-1.5">
        Menos
        {RAMPA_SECUENCIAL.map((c) => (
          <span key={c} aria-hidden className="size-3 rounded-[3px]" style={{ background: c }} />
        ))}
        Más <span className="cifras">(máx. {formatear(max, formato, moneda, idioma)})</span>
      </span>
    </div>
  );
}

// Mapa de calor de calendario -------------------------------------------------------------------

const DIAS_SEMANA = ["L", "M", "X", "J", "V", "S", "D"];
const NOMBRE_DIA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

export function Calendario({ r, moneda, idioma }: Comun) {
  const zona = useRef<HTMLDivElement>(null);
  const [activo, setActivo] = useState<{ dia: string; x: number; y: number } | null>(null);
  const met = metricas(r)[0];
  const dim = dimensiones(r)[0];
  const datos = useMemo(() => {
    const porDia = new Map<string, number | null>();
    for (const f of r.filas) if (f.dimensiones[0]?.valor) porDia.set(f.dimensiones[0].valor, f.valores[0]);
    return porDia;
  }, [r]);
  if (!met || dim?.id !== "dia") return null;

  const { semanas, meses } = semanasCalendario(r.periodo.desde, r.periodo.hasta);
  const valores = [...datos.values()].filter((v): v is number => v !== null);
  const max = Math.max(0, ...valores);
  const negativos = valores.some((v) => v < 0);
  const mejor = [...datos.entries()].reduce<[string, number] | null>((m, [d, v]) => (v !== null && v > 0 && (!m || v > m[1]) ? [d, v] : m), null);
  const fmt = (v: number | null) => formatear(v, met.formato, moneda, idioma);
  const n = semanas.length;

  const mover = (dia: string, el: HTMLElement) => {
    const caja = zona.current?.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    if (!caja) return;
    setActivo({ dia, x: ((c.left + c.width / 2 - caja.left) / caja.width) * 100, y: c.top - caja.top });
  };

  return (
    <figure className="m-0">
      <div className="overflow-x-auto pb-1">
        <div ref={zona} className="relative" style={{ minWidth: n * 14 + 28, maxWidth: n * 48 + 28 }} onPointerLeave={() => setActivo(null)}>
          {/* Meses */}
          <div aria-hidden className="relative mb-1 ml-7 h-4 text-[12px] text-muted-foreground">
            {meses.map((m, i) => (
              <span key={m.mes} className="absolute whitespace-nowrap" style={{ left: `${(m.semana / n) * 100}%` }}>
                {MESES_CORTOS[Number(m.mes.slice(5)) - 1]}
                {i === 0 || m.mes.endsWith("-01") ? ` ${m.mes.slice(0, 4)}` : ""}
              </span>
            ))}
          </div>
          <div className="flex gap-[3px]">
            <div aria-hidden className="grid w-6 shrink-0 grid-rows-7 gap-[3px] text-[11px] text-muted-foreground">
              {DIAS_SEMANA.map((d) => (
                <span key={d} className="flex items-center">
                  {d}
                </span>
              ))}
            </div>
            <div className="grid flex-1 gap-[3px]" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {semanas.map((s) => (
                <div key={s.inicio} className="grid grid-rows-7 gap-[3px]">
                  {s.dias.map((d, k) => {
                    if (!d) return <span key={k} aria-hidden className="aspect-square" />;
                    const v = datos.get(d) ?? 0;
                    const e = escalon(v, max);
                    return (
                      <span
                        key={d}
                        aria-hidden
                        className={cn(
                          "aspect-square rounded-[3px]",
                          e < 0 && "bg-muted ring-1 ring-border ring-inset",
                          activo?.dia === d && "outline outline-2 outline-offset-1 outline-foreground",
                        )}
                        style={e >= 0 ? { background: RAMPA_SECUENCIAL[e] } : undefined}
                        onPointerEnter={(ev) => mover(d, ev.currentTarget)}
                        onPointerDown={(ev) => mover(d, ev.currentTarget)}
                        data-dia={d}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          {activo && (
            <Globo x={activo.x} y={activo.y}>
              <p className="font-medium first-letter:uppercase">
                {NOMBRE_DIA[(new Date(`${activo.dia}T00:00:00Z`).getUTCDay() + 6) % 7]}, {textoFecha(activo.dia, true)}
              </p>
              <Fila nombre={met.nombre} valor={fmt(datos.get(activo.dia) ?? 0)} />
            </Globo>
          )}
        </div>
      </div>
      <figcaption className="mt-1 flex flex-wrap items-start justify-between gap-2">
        <p className="mt-4 text-[13px] text-muted-foreground">
          {mejor ? (
            <>
              Mejor día: <span className="font-medium text-foreground">{textoFecha(mejor[0], true)}</span> · <span className="cifras">{fmt(mejor[1])}</span>
            </>
          ) : (
            "Sin datos en el periodo."
          )}
          {negativos && <span className="block text-[12px]">Los días en negativo (más devoluciones que ventas) se pintan como cero.</span>}
        </p>
        <LeyendaRampa max={max} formato={met.formato} moneda={moneda} idioma={idioma} cero="Cero" />
      </figcaption>
    </figure>
  );
}

// Cascada -------------------------------------------------------------------------------------

const ALTO_CASCADA = 260;

export function Cascada({ r, moneda, idioma, alto = ALTO_CASCADA }: Comun & { alto?: number }) {
  const [activo, setActivo] = useState<number | null>(null);
  const mets = metricas(r);
  if (dimensiones(r).length || mets.length < 2) return null;
  const pasos = pasosCascada(
    mets.map((m) => m.id),
    r.totales,
  );
  const formato = mets[0].formato;
  const esc = escala(Math.min(...pasos.flatMap((p) => [p.de, p.a])), Math.max(...pasos.flatMap((p) => [p.de, p.a])));
  const py = (v: number) => alto - ((v - esc.min) / (esc.max - esc.min)) * alto;
  const n = pasos.length;
  const banda = 100 / n;
  const fmt = (v: number | null, compacto = false) => formatear(v, formato, moneda, idioma, compacto);
  const conSigno = (p: (typeof pasos)[number]) => (p.tipo === "total" ? fmt(p.valor) : `${p.valor >= 0 ? "+" : "−"}${fmt(Math.abs(p.valor))}`);
  const NOMBRE_TIPO = { total: "Total", suma: "Suma", resta: "Resta" } as const;

  return (
    <figure className="m-0">
      <div className="flex">
        <div aria-hidden className="relative mr-3 w-14 shrink-0" style={{ height: alto }}>
          {esc.marcas.map((v) => (
            <span key={v} className="cifras absolute right-0 -translate-y-1/2 whitespace-nowrap text-[12px] text-muted-foreground" style={{ top: py(v) }}>
              {fmt(v, true)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height: alto }} onPointerLeave={() => setActivo(null)}>
            {esc.marcas.map((v) => (
              <div
                key={v}
                aria-hidden
                className={cn("absolute inset-x-0 border-t", v === 0 ? "border-muted-foreground/50" : "border-border")}
                style={{ top: py(v) }}
              />
            ))}
            {pasos.map((p, i) => {
              const arriba = Math.max(p.de, p.a);
              const abajo = Math.min(p.de, p.a);
              const izq = i * banda + banda * 0.16;
              const ancho = banda * 0.68;
              const siguiente = pasos[i + 1];
              return (
                <div key={p.id} onPointerEnter={() => setActivo(i)} onPointerDown={() => setActivo(i)}>
                  <div aria-hidden className={cn("absolute inset-y-0", activo === i && "bg-muted/60")} style={{ left: `${i * banda}%`, width: `${banda}%` }} />
                  <div
                    aria-hidden
                    className="absolute"
                    style={{
                      left: `${izq}%`,
                      width: `${ancho}%`,
                      top: py(arriba),
                      height: Math.max(2, py(abajo) - py(arriba)),
                      background: COLORES_CASCADA[p.tipo],
                      borderRadius: p.tipo === "resta" ? "0 0 4px 4px" : "4px 4px 0 0",
                    }}
                  />
                  <span
                    aria-hidden
                    className="cifras absolute -translate-x-1/2 whitespace-nowrap text-[11px] font-medium"
                    style={{ left: `${izq + ancho / 2}%`, top: py(arriba) - 18 }}
                  >
                    {conSigno(p)}
                  </span>
                  {/* Conector: del final de este tramo al principio del siguiente. */}
                  {siguiente && siguiente.tipo !== "total" && (
                    <div
                      aria-hidden
                      className="absolute border-t border-dashed border-muted-foreground/60"
                      style={{ left: `${izq + ancho}%`, width: `${banda * 0.32}%`, top: py(p.a) }}
                    />
                  )}
                </div>
              );
            })}
            {activo !== null && (
              <Globo x={(activo + 0.5) * banda} y={py(Math.max(pasos[activo].de, pasos[activo].a))}>
                <p className="font-medium">{mets[activo].nombre}</p>
                <Fila nombre={NOMBRE_TIPO[pasos[activo].tipo]} valor={conSigno(pasos[activo])} color={COLORES_CASCADA[pasos[activo].tipo]} />
                {r.totalesComparacion && <Fila nombre="Antes" valor={fmt(r.totalesComparacion[activo])} />}
                {mets[activo].formula && <p className="mt-1 text-[11px] text-muted-foreground">{mets[activo].formula}</p>}
              </Globo>
            )}
          </div>
          <div aria-hidden className="mt-2 grid text-center text-[12px] leading-tight" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {pasos.map((p, i) => {
              const v = r.totalesComparacion ? variacion(r.totales[i], r.totalesComparacion[i]) : null;
              return (
                <span key={p.id} className="px-0.5">
                  <span className={cn("block", p.tipo === "total" ? "font-medium" : "text-muted-foreground")}>{mets[i].nombre}</span>
                  {v && <span className="cifras block text-[11px] text-muted-foreground">{v.texto}</span>}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <figcaption className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
        {(["total", "suma", "resta"] as const).map((t) => (
          <span key={t} className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-4 rounded-sm" style={{ background: COLORES_CASCADA[t] }} />
            {NOMBRE_TIPO[t]}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

// Mapa de árbol --------------------------------------------------------------------------------

const MAX_CASILLAS = 20;
const ALTO_ARBOL = 420;
const GRIS_OTROS = "#d4d4d8";

export function Arbol({ r, moneda, idioma }: Comun) {
  const [activo, setActivo] = useState<number | null>(null);
  const met = metricas(r)[0];
  const dims = dimensiones(r);
  if (!met || dims.length !== 1) return null;
  type Item = { etiqueta: string; valor: number; otros: number };
  const todos: Item[] = r.filas.map((f) => ({ etiqueta: f.dimensiones[0].etiqueta, valor: f.valores[0] ?? 0, otros: 0 }));
  const fuera = todos.filter((t) => t.valor <= 0).length;
  const items = conOtros(todos, MAX_CASILLAS, (resto) => ({ etiqueta: "Otros", valor: resto.reduce((s, x) => s + x.valor, 0), otros: resto.length }));
  const total = items.reduce((s, x) => s + x.valor, 0);
  const casillas = cuadricular(
    items.map((item) => ({ item, valor: item.valor })),
    1000,
    ALTO_ARBOL,
  );
  const reales = items.filter((i) => !i.otros);
  const tono = (it: Item) => {
    if (it.otros) return GRIS_OTROS;
    const rango = reales.indexOf(it);
    return RAMPA_ORDINAL[
      RAMPA_ORDINAL.length - 1 - Math.min(RAMPA_ORDINAL.length - 1, Math.floor((rango / Math.max(1, reales.length)) * RAMPA_ORDINAL.length))
    ];
  };
  const fmt = (v: number) => formatear(v, met.formato, moneda, idioma);
  const parte = (v: number) => `${((v / total) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;

  if (!casillas.length) return <p className="py-10 text-center text-[13px] text-muted-foreground">No hay valores positivos que repartir en el periodo.</p>;

  return (
    <figure className="m-0">
      <div className="relative w-full" style={{ height: ALTO_ARBOL }} onPointerLeave={() => setActivo(null)}>
        {casillas.map((c, i) => {
          const fondo = tono(c.item);
          const color = c.item.otros ? "#18181b" : textoSobre(fondo);
          const grande = c.ancho > 90 && c.alto > 52;
          return (
            <div
              key={c.item.etiqueta}
              className={cn(
                "absolute overflow-hidden rounded-[4px] p-2 text-[12px] leading-tight",
                activo === i && "outline outline-2 outline-offset-[-2px] outline-foreground",
              )}
              style={{
                left: `calc(${(c.x / 1000) * 100}% + 1px)`,
                top: c.y + 1,
                width: `calc(${(c.ancho / 1000) * 100}% - 2px)`,
                height: Math.max(0, c.alto - 2),
                background: fondo,
                color,
              }}
              onPointerEnter={() => setActivo(i)}
              onPointerDown={() => setActivo(i)}
            >
              {grande && (
                <>
                  <span className="block truncate font-medium">{c.item.etiqueta}</span>
                  <span className="cifras block truncate opacity-90">{fmt(c.item.valor)}</span>
                  <span className="cifras block truncate opacity-80">{parte(c.item.valor)}</span>
                </>
              )}
            </div>
          );
        })}
        {activo !== null && casillas[activo] && (
          <Globo x={((casillas[activo].x + casillas[activo].ancho / 2) / 1000) * 100} y={casillas[activo].y + 12}>
            <p className="font-medium">{casillas[activo].item.etiqueta}</p>
            <Fila nombre={met.nombre} valor={fmt(casillas[activo].item.valor)} />
            <Fila nombre="Del total" valor={parte(casillas[activo].item.valor)} />
            {casillas[activo].item.otros > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">Agrupa {casillas[activo].item.otros} valores más pequeños.</p>
            )}
          </Globo>
        )}
      </div>
      <figcaption className="mt-3 text-[12px] text-muted-foreground">
        El tamaño de cada casilla es su parte de {enMinuscula(met.nombre)} ({fmt(total)}); los tonos más oscuros son los mayores.
        {fuera > 0 && ` ${fuera === 1 ? "Un valor en cero o negativo queda" : `${fuera} valores en cero o negativos quedan`} fuera (están en la tabla).`}
      </figcaption>
    </figure>
  );
}

// Dispersión -----------------------------------------------------------------------------------

const ALTO_DISPERSION = 300;
const ETIQUETADOS = 3;

export function Dispersion({ r, moneda, idioma }: Comun) {
  const zona = useRef<HTMLDivElement>(null);
  const [activo, setActivo] = useState<number | null>(null);
  const mets = metricas(r);
  if (dimensiones(r).length !== 1 || mets.length < 2) return null;
  const [mx, my] = mets;
  const puntos = r.filas
    .map((f, i) => ({ i, etiqueta: f.dimensiones[0].etiqueta, x: f.valores[0], y: f.valores[1] }))
    .filter((p): p is { i: number; etiqueta: string; x: number; y: number } => p.x !== null && p.y !== null);
  const ex = escala(Math.min(...puntos.map((p) => p.x), 0), Math.max(...puntos.map((p) => p.x), 0));
  const ey = escala(Math.min(...puntos.map((p) => p.y), 0), Math.max(...puntos.map((p) => p.y), 0));
  const px = (v: number) => ((v - ex.min) / (ex.max - ex.min)) * 100;
  const py = (v: number) => ALTO_DISPERSION - ((v - ey.min) / (ey.max - ey.min)) * ALTO_DISPERSION;
  const fx = (v: number | null, c = false) => formatear(v, mx.formato, moneda, idioma, c);
  const fy = (v: number | null, c = false) => formatear(v, my.formato, moneda, idioma, c);
  const destacados = new Set(
    [...puntos]
      .sort((a, b) => b.y - a.y)
      .slice(0, ETIQUETADOS)
      .map((p) => p.i),
  );

  const mover = (clientX: number, clientY: number) => {
    const caja = zona.current?.getBoundingClientRect();
    if (!caja) return;
    let mejor: number | null = null;
    let dist = 28 ** 2;
    for (const p of puntos) {
      const dx = (px(p.x) / 100) * caja.width - (clientX - caja.left);
      const dy = py(p.y) - (clientY - caja.top);
      const d = dx * dx + dy * dy;
      if (d < dist) {
        dist = d;
        mejor = p.i;
      }
    }
    setActivo(mejor);
  };
  const act = puntos.find((p) => p.i === activo);

  return (
    <figure className="m-0">
      <p className="mb-2 ml-[4.25rem] text-[12px] font-medium text-muted-foreground">↑ {my.nombre}</p>
      <div className="flex">
        <div aria-hidden className="relative mr-3 w-14 shrink-0" style={{ height: ALTO_DISPERSION }}>
          {ey.marcas.map((v) => (
            <span key={v} className="cifras absolute right-0 -translate-y-1/2 whitespace-nowrap text-[12px] text-muted-foreground" style={{ top: py(v) }}>
              {fy(v, true)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            ref={zona}
            className="relative touch-pan-y select-none"
            style={{ height: ALTO_DISPERSION }}
            onPointerMove={(e) => mover(e.clientX, e.clientY)}
            onPointerDown={(e) => mover(e.clientX, e.clientY)}
            onPointerLeave={() => setActivo(null)}
          >
            {ey.marcas.map((v) => (
              <div
                key={`y${v}`}
                aria-hidden
                className={cn("absolute inset-x-0 border-t", v === 0 ? "border-muted-foreground/50" : "border-border")}
                style={{ top: py(v) }}
              />
            ))}
            {ex.marcas.map((v) => (
              <div
                key={`x${v}`}
                aria-hidden
                className={cn("absolute inset-y-0 border-l", v === 0 ? "border-muted-foreground/50" : "border-border/60")}
                style={{ left: `${px(v)}%` }}
              />
            ))}
            {puntos.map((p) => (
              <span
                key={p.i}
                aria-hidden
                className={cn("absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", activo === p.i && "size-3.5")}
                style={{ left: `${px(p.x)}%`, top: py(p.y), background: "#de2a2a" }}
              />
            ))}
            {puntos
              .filter((p) => destacados.has(p.i) && p.i !== activo)
              .map((p) => (
                <span
                  key={`e${p.i}`}
                  aria-hidden
                  className="absolute max-w-[160px] truncate text-[11px] text-muted-foreground"
                  style={{ top: py(p.y) - 7, ...(px(p.x) > 70 ? { right: `calc(${100 - px(p.x)}% + 9px)` } : { left: `calc(${px(p.x)}% + 9px)` }) }}
                >
                  {p.etiqueta}
                </span>
              ))}
            {act && (
              <Globo x={px(act.x)} y={py(act.y)}>
                <p className="font-medium">{act.etiqueta}</p>
                <Fila nombre={mx.nombre} valor={fx(act.x)} />
                <Fila nombre={my.nombre} valor={fy(act.y)} />
              </Globo>
            )}
          </div>
          <div aria-hidden className="relative mt-2 h-4 text-[12px] text-muted-foreground">
            {ex.marcas.map((v, k) => (
              <span
                key={v}
                className="cifras absolute whitespace-nowrap"
                style={{ left: `${px(v)}%`, transform: k === 0 ? "none" : k === ex.marcas.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}
              >
                {fx(v, true)}
              </span>
            ))}
          </div>
          <p className="mt-2 text-right text-[12px] font-medium text-muted-foreground">{mx.nombre} →</p>
        </div>
      </div>
      <figcaption className="mt-2 text-[12px] text-muted-foreground">
        Un punto por {enMinuscula(dimensiones(r)[0].nombre)} ({puntos.length}). Con nombre, los {Math.min(ETIQUETADOS, puntos.length)} de más{" "}
        {enMinuscula(my.nombre)}.
        {mets.length > 2 &&
          ` ${mets
            .slice(2)
            .map((m) => m.nombre)
            .join(", ")}: solo en la tabla.`}
      </figcaption>
    </figure>
  );
}

// Embudo ---------------------------------------------------------------------------------------

/** Cada paso con su parte del primero (texto y barra) y lo que pasa al siguiente. El color no lleva el dato. */
export function Embudo({ r, nombres, moneda, idioma }: Comun & { nombres?: string[] }) {
  const mets = metricas(r);
  if (dimensiones(r).length || mets.length < 2) return null;
  const base = r.totales[0] ?? 0;
  const baseComp = r.totalesComparacion?.[0] ?? null;
  const pct = (v: number) => `${(v * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;
  return (
    <ol className="grid gap-1">
      {mets.map((m, i) => {
        const v = r.totales[i] ?? 0;
        const parte = base ? v / base : 0;
        const comp = r.totalesComparacion?.[i] ?? null;
        const vc = comp !== null && baseComp ? variacion(parte, comp / baseComp) : null;
        const anterior = i > 0 ? (r.totales[i - 1] ?? 0) : null;
        return (
          <li key={m.id} className="grid gap-1">
            {anterior !== null && (
              <span className="cifras ml-1 text-[12px] text-muted-foreground">↓ {anterior ? pct(v / anterior) : "—"} pasan al siguiente paso</span>
            )}
            <span className="flex justify-between gap-3 text-[13px]">
              <span title={m.formula}>{nombres?.[i] ?? m.nombre}</span>
              <span className="cifras">
                <span className="font-semibold">{pct(parte)}</span>
                <span className="ml-2 text-muted-foreground">
                  {formatear(v, m.formato, moneda, idioma)}
                  {vc ? ` · ${vc.texto}` : ""}
                </span>
              </span>
            </span>
            <span aria-hidden className="h-3 overflow-hidden rounded-[4px] bg-muted">
              <span className="block h-full rounded-[4px] bg-primary" style={{ width: `${Math.max(0, Math.min(1, parte)) * 100}%` }} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Cuadrícula RFM -------------------------------------------------------------------------------

const NOMBRE_SEGMENTO: Record<string, string> = {
  campeones: "Campeones",
  leales: "Leales",
  prometedores: "Prometedores",
  nuevos: "Nuevos",
  necesitan_atencion: "Necesitan atención",
  en_riesgo: "En riesgo",
  a_punto_de_irse: "A punto de irse",
  perdidos: "Perdidos",
};

export function MapaRfm({ r, moneda, idioma }: Comun) {
  const [activo, setActivo] = useState<string | null>(null);
  const met = metricas(r)[0];
  const ids = r.columnas.filter((c) => c.tipo === "dimension").map((c) => c.id);
  const ir = ids.indexOf("r");
  const ifm = ids.indexOf("fm");
  if (!met || ir < 0 || ifm < 0 || ids.length !== 2) return null;

  // Bloques: cada segmento es un rectángulo de la cuadrícula R (filas, 5 arriba) × FM (columnas).
  const bloques = new Map<string, { fila: [number, number]; col: [number, number]; valor: number; comp: number }>();
  for (let rr = 1; rr <= 5; rr++)
    for (let fm = 1; fm <= 5; fm++) {
      const s = segmentoRfm(rr, fm);
      const fila = 6 - rr;
      const b = bloques.get(s) ?? { fila: [fila, fila], col: [fm, fm], valor: 0, comp: 0 };
      b.fila = [Math.min(b.fila[0], fila), Math.max(b.fila[1], fila)];
      b.col = [Math.min(b.col[0], fm), Math.max(b.col[1], fm)];
      bloques.set(s, b);
    }
  for (const f of r.filas) {
    const s = segmentoRfm(Number(f.dimensiones[ir].valor), Number(f.dimensiones[ifm].valor));
    const b = bloques.get(s)!;
    b.valor += f.valores[0] ?? 0;
    b.comp += f.comparacion?.[0] ?? 0;
  }
  const total = [...bloques.values()].reduce((s, b) => s + b.valor, 0);
  const max = Math.max(0, ...[...bloques.values()].map((b) => b.valor));
  const fmt = (v: number) => formatear(v, met.formato, moneda, idioma);
  const parte = (v: number) => (total ? `${((v / total) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %` : "—");

  return (
    <figure className="m-0">
      <div className="flex gap-2">
        <div aria-hidden className="flex w-5 shrink-0 items-center justify-center">
          <span className="-rotate-90 whitespace-nowrap text-[12px] font-medium text-muted-foreground">Recencia (R) · 5 = hace poco</span>
        </div>
        <div aria-hidden className="grid w-4 shrink-0 grid-rows-5 gap-[3px] text-center text-[11px] text-muted-foreground">
          {[5, 4, 3, 2, 1].map((n) => (
            <span key={n} className="flex items-center justify-center">
              {n}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="grid h-[360px] grid-cols-5 grid-rows-5 gap-[3px]" onPointerLeave={() => setActivo(null)}>
            {[...bloques.entries()].map(([s, b]) => {
              const e = escalon(b.valor, max);
              const fondo = e >= 0 ? RAMPA_SECUENCIAL[e] : undefined;
              const v = r.totalesComparacion ? variacion(b.valor, b.comp) : null;
              return (
                <div
                  key={s}
                  className={cn(
                    "relative flex min-w-0 flex-col justify-between overflow-hidden rounded-[4px] p-2.5 text-[12px] leading-tight",
                    e < 0 && "bg-muted text-muted-foreground ring-1 ring-border ring-inset",
                    activo === s && "outline outline-2 outline-offset-[-2px] outline-foreground",
                  )}
                  style={{
                    gridRow: `${b.fila[0]} / ${b.fila[1] + 1}`,
                    gridColumn: `${b.col[0]} / ${b.col[1] + 1}`,
                    ...(fondo ? { background: fondo, color: textoSobre(fondo) } : {}),
                  }}
                  onPointerEnter={() => setActivo(s)}
                  onPointerDown={() => setActivo(s)}
                >
                  <span className="truncate font-semibold">{NOMBRE_SEGMENTO[s]}</span>
                  <span>
                    <span className="cifras block truncate text-[15px] font-semibold">{fmt(b.valor)}</span>
                    <span className="cifras block truncate opacity-85">
                      {parte(b.valor)}
                      {v ? ` · ${v.texto}` : ""}
                    </span>
                  </span>
                  {activo === s && (
                    <span role="status" className="sr-only">
                      {NOMBRE_SEGMENTO[s]}: {fmt(b.valor)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div aria-hidden className="mt-1 grid grid-cols-5 gap-[3px] text-center text-[11px] text-muted-foreground">
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
          <p aria-hidden className="mt-1 text-center text-[12px] font-medium text-muted-foreground">
            Frecuencia y valor (FM) · 5 = compran más y gastan más
          </p>
        </div>
      </div>
      <div className="mt-3 min-h-[3.25rem] rounded-lg border bg-muted/40 px-4 py-2.5 text-[13px]" aria-live="polite">
        {activo ? (
          <>
            <span className="font-medium">{NOMBRE_SEGMENTO[activo]}.</span> <span className="text-muted-foreground">{QUE_HACER_RFM[activo]}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Pasa por un segmento para ver qué hacer con él.</span>
        )}
      </div>
      <LeyendaRampa max={max} formato={met.formato} moneda={moneda} idioma={idioma} cero="Ninguno" />
    </figure>
  );
}
