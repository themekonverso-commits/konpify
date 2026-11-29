"use client";

import { useMemo, useRef, useState } from "react";

/**
 * Gráfica de línea de una métrica en el tiempo, con el periodo anterior para comparar
 * (patrón de los informes del admin de referencia).
 * - Periodo actual: rojo de marca #DE2A2A, línea continua de 2 px.
 * - Periodo anterior: #EE8F8F, punteada (el trazo también distingue la serie, no solo el color).
 *   Par validado con el validador de dataviz (ΔE normal 19,4; CVD 16,9).
 * - Curva monótona: suaviza sin inventar valores por debajo de 0 ni picos que no existen.
 * - Un solo eje Y con rejilla discreta; cruceta y tooltip al pasar; tabla para lectores de pantalla.
 *
 * No mide el contenedor: el trazo es un SVG que se estira al ancho (con grosor de línea fijo,
 * `vector-effect`) y los ejes, puntos y tooltip son HTML colocado en porcentajes. Así se pinta
 * desde el primer render del servidor y en cualquier ancho.
 */
export type PuntoLinea = { etiqueta: string; etiquetaLarga: string; actual: number; anterior: number | null; etiquetaAnterior: string };

const ROJO = "#DE2A2A";
const ROJO_CLARO = "#EE8F8F";
const ALTO_TRAZO = 220; // alto de la zona de la línea, en px
const ANCHO_VIRTUAL = 1000; // el eje X se calcula en 0–1000 y el SVG se estira

/** Escala «bonita»: 0, 20, 40, 60, 80… con 4-5 marcas. */
function marcas(maximo: number) {
  if (maximo <= 0) return { tope: 1, pasos: [0] };
  const bruto = maximo / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= bruto) ?? 10 * potencia;
  const tope = Math.ceil(maximo / paso) * paso;
  const pasos: number[] = [];
  for (let v = 0; v <= tope + paso / 2; v += paso) pasos.push(v);
  return { tope, pasos };
}

/** Trazado suave y monótono (Fritsch–Carlson) que pasa por todos los puntos. */
function trazado(p: [number, number][]) {
  if (p.length < 2) return "";
  const n = p.length;
  const d: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let r = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    r += ` C${p[i][0] + h},${p[i][1] + m[i] * h} ${p[i + 1][0] - h},${p[i + 1][1] - m[i + 1] * h} ${p[i + 1][0]},${p[i + 1][1]}`;
  }
  return r;
}

export function GraficaLinea({
  titulo,
  puntos,
  moneda,
  idioma,
  leyendaActual,
  leyendaAnterior,
}: {
  titulo: string;
  puntos: PuntoLinea[];
  moneda: string;
  idioma: string;
  leyendaActual: string;
  leyendaAnterior: string;
}) {
  const zona = useRef<HTMLDivElement>(null);
  const [activo, setActivo] = useState<number | null>(null);

  const dinero = useMemo(() => {
    const completo = new Intl.NumberFormat(idioma, { style: "currency", currency: moneda });
    const eje = new Intl.NumberFormat(idioma, { style: "currency", currency: moneda, maximumFractionDigits: 0, notation: "compact" });
    return { completo: (c: number) => completo.format(c / 100), eje: (c: number) => eje.format(c / 100) };
  }, [moneda, idioma]);

  const n = puntos.length;
  const hayAnterior = puntos.some((p) => p.anterior !== null);
  const maximo = Math.max(0, ...puntos.map((p) => p.actual), ...puntos.map((p) => p.anterior ?? 0));
  const { tope, pasos } = marcas(maximo);
  const pct = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100); // posición X en %
  const py = (v: number) => ALTO_TRAZO - (v / tope) * ALTO_TRAZO; // posición Y en px
  const vx = (i: number) => (pct(i) / 100) * ANCHO_VIRTUAL;
  const lineaActual = trazado(puntos.map((p, i) => [vx(i), py(p.actual)]));
  const lineaAnterior = hayAnterior ? trazado(puntos.map((p, i) => [vx(i), py(p.anterior ?? 0)])) : "";
  const cada = Math.max(1, Math.ceil(n / 5)); // unas 5 fechas en el eje X
  const p = activo !== null ? puntos[activo] : null;

  const alMover = (clientX: number) => {
    const el = zona.current;
    if (!el || n === 0) return;
    const r = el.getBoundingClientRect();
    const i = n <= 1 ? 0 : Math.round(((clientX - r.left) / r.width) * (n - 1));
    setActivo(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <figure className="m-0">
      <div className="flex">
        {/* Eje Y */}
        <div aria-hidden className="relative mr-3 w-12 shrink-0" style={{ height: ALTO_TRAZO }}>
          {pasos.map((v) => (
            <span key={v} className="cifras absolute right-0 -translate-y-1/2 text-[12px] text-muted-foreground" style={{ top: py(v) }}>
              {dinero.eje(v)}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            ref={zona}
            className="relative touch-pan-y select-none"
            style={{ height: ALTO_TRAZO }}
            onPointerMove={(e) => alMover(e.clientX)}
            onPointerDown={(e) => alMover(e.clientX)}
            onPointerLeave={() => setActivo(null)}
          >
            {pasos.map((v) => (
              <div key={v} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ top: py(v) }} />
            ))}

            <svg
              aria-hidden
              className="absolute inset-0 h-full w-full overflow-visible"
              viewBox={`0 0 ${ANCHO_VIRTUAL} ${ALTO_TRAZO}`}
              preserveAspectRatio="none"
            >
              {lineaAnterior && (
                <path d={lineaAnterior} fill="none" stroke={ROJO_CLARO} strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              )}
              {lineaActual && (
                <path d={lineaActual} fill="none" stroke={ROJO} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              )}
            </svg>

            {/* Con un solo día (Hoy) no hay línea: se marca el punto. */}
            {n === 1 && activo === null && <Punto x={50} y={py(puntos[0].actual)} color={ROJO} />}

            {p && activo !== null && (
              <>
                <div aria-hidden className="absolute inset-y-0 border-l border-dashed border-muted-foreground/60" style={{ left: `${pct(activo)}%` }} />
                {hayAnterior && p.anterior !== null && <Punto x={pct(activo)} y={py(p.anterior)} color={ROJO_CLARO} />}
                <Punto x={pct(activo)} y={py(p.actual)} color={ROJO} />
                <div
                  role="status"
                  className="pointer-events-none absolute top-1 z-10 w-max rounded-lg border bg-popover px-3 py-2 text-[12px] shadow-md"
                  style={
                    pct(activo) > 50
                      ? { right: `calc(${100 - pct(activo)}% + 12px)` }
                      : { left: `calc(${pct(activo)}% + 12px)` }
                  }
                >
                  <p className="flex items-center gap-2">
                    <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: ROJO }} />
                    <span className="text-muted-foreground">{p.etiquetaLarga}</span>
                    <span className="cifras ml-auto pl-3 font-semibold">{dinero.completo(p.actual)}</span>
                  </p>
                  {hayAnterior && p.anterior !== null && (
                    <p className="mt-1 flex items-center gap-2">
                      <span aria-hidden className="w-3 border-t-2 border-dotted" style={{ borderColor: ROJO_CLARO }} />
                      <span className="text-muted-foreground">{p.etiquetaAnterior}</span>
                      <span className="cifras ml-auto pl-3">{dinero.completo(p.anterior)}</span>
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Eje X */}
          <div aria-hidden className="relative mt-2 h-4 text-[12px] text-muted-foreground">
            {puntos.map((pt, i) =>
              i % cada === 0 || i === n - 1 ? (
                <span
                  key={pt.etiquetaLarga}
                  className="absolute whitespace-nowrap"
                  style={{
                    left: `${pct(i)}%`,
                    transform: n > 1 && i === 0 ? "none" : n > 1 && i === n - 1 ? "translateX(-100%)" : "translateX(-50%)",
                  }}
                >
                  {pt.etiqueta}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>

      <figcaption className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-4 rounded" style={{ background: ROJO }} />
          {leyendaActual}
        </span>
        {hayAnterior && (
          <span className="flex items-center gap-2">
            <span aria-hidden className="w-4 border-t-2 border-dotted" style={{ borderColor: ROJO_CLARO }} />
            {leyendaAnterior}
          </span>
        )}
      </figcaption>

      <table className="sr-only">
        <caption>{titulo}</caption>
        <thead>
          <tr>
            <th scope="col">Día</th>
            <th scope="col">{leyendaActual}</th>
            {hayAnterior && <th scope="col">{leyendaAnterior}</th>}
          </tr>
        </thead>
        <tbody>
          {puntos.map((pt) => (
            <tr key={pt.etiquetaLarga}>
              <th scope="row">{pt.etiquetaLarga}</th>
              <td>{dinero.completo(pt.actual)}</td>
              {hayAnterior && <td>{pt.anterior === null ? "—" : dinero.completo(pt.anterior)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Punto({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <span
      aria-hidden
      className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
      style={{ left: `${x}%`, top: y, background: color }}
    />
  );
}
