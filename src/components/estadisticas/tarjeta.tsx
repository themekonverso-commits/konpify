"use client";

import { InfoIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Cascada, Embudo } from "@/components/informes/avanzadas";
import { Grafica, ListaDimension } from "@/components/informes/grafica";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Resultado } from "@/lib/informes/motor";
import type { DatosTarjeta } from "@/lib/informes/panel";
import { COLOR_COMPARACION, formatear, seriesDe, textoRango, variacion } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";

type Comun = { moneda: string; idioma: string };
const ROJO = "#de2a2a";

/** Una tarjeta del panel: título con su definición, el cuerpo según su forma y «Ver datos». */
export function Tarjeta({ t, moneda, idioma }: { t: DatosTarjeta } & Comun) {
  const [datos, setDatos] = useState(false);
  const tieneTabla = Boolean(t.resultado) && t.forma !== "kpi";
  return (
    <section
      aria-labelledby={`t-${t.id}`}
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card p-4 shadow-xs md:p-5",
        t.ancho === 2 && "md:col-span-2",
        t.ancho === 4 && "md:col-span-2 xl:col-span-4",
      )}
    >
      <header className="mb-3 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h2 id={`t-${t.id}`} className="truncate text-sm font-semibold">
            {t.titulo}
          </h2>
          <Popover>
            <PopoverTrigger
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={`Qué mide «${t.titulo}»`}
            >
              <InfoIcon aria-hidden className="size-3.5" />
            </PopoverTrigger>
            <PopoverContent className="w-72 p-3 text-[13px]">
              <p className="font-semibold">{t.titulo}</p>
              <p className="mt-1 text-muted-foreground">{t.explicacion}</p>
              {t.formula && <p className="mt-2 rounded-md bg-muted px-2 py-1.5 font-mono text-[11px]">{t.formula}</p>}
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[12px]">
          {tieneTabla && (
            <button
              type="button"
              onClick={() => setDatos(!datos)}
              aria-pressed={datos}
              className="font-medium text-muted-foreground hover:text-foreground aria-pressed:text-foreground"
            >
              {datos ? "Ver gráfica" : "Ver datos"}
            </button>
          )}
          {t.enlace && (
            <Link href={t.enlace} className="font-medium text-rojo-texto hover:underline">
              Ver informe
            </Link>
          )}
        </div>
      </header>
      {t.error ? (
        <p className="text-sm text-muted-foreground">{t.error}</p>
      ) : datos && t.resultado ? (
        <TablaDatos r={t.resultado} moneda={moneda} idioma={idioma} />
      ) : (
        <Cuerpo t={t} moneda={moneda} idioma={idioma} />
      )}
    </section>
  );
}

function Cuerpo({ t, moneda, idioma }: { t: DatosTarjeta } & Comun) {
  const r = t.resultado;
  switch (t.forma) {
    case "kpi":
      return r ? <Kpi r={r} moneda={moneda} idioma={idioma} /> : null;
    case "linea":
      return r ? <Linea r={r} moneda={moneda} idioma={idioma} /> : null;
    case "lista":
      return r ? <Lista r={r} vacio={t.vacio} moneda={moneda} idioma={idioma} /> : null;
    case "cascada":
      return r ? <Cascada r={r} moneda={moneda} idioma={idioma} alto={200} /> : null;
    case "embudo":
      return r ? <Embudo r={r} nombres={["Sesiones", "Añadieron al carrito", "Llegaron al pago", "Compraron"]} moneda={moneda} idioma={idioma} /> : null;
    case "canales":
      return r ? <Canales sesiones={r} ventas={t.ventasPorFuente ?? null} moneda={moneda} idioma={idioma} /> : null;
    case "cohortes":
      return t.cohortes ? <Cohortes c={t.cohortes} /> : null;
  }
}

/** Total con su variación y una minigráfica (actual en rojo; comparación punteada). */
function Kpi({ r, moneda, idioma }: { r: Resultado } & Comun) {
  const m = r.columnas.find((c) => c.tipo === "metrica")!;
  const v = r.totalesComparacion ? variacion(r.totales[0], r.totalesComparacion[0]) : null;
  const actual = r.filas.map((f) => f.valores[0] ?? 0);
  const comp = r.comparacion ? r.filas.map((f) => f.comparacion?.[0] ?? 0) : null;
  return (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="cifras text-2xl font-semibold tracking-tight">{formatear(r.totales[0], m.formato, moneda, idioma)}</p>
        {v && <p className="cifras text-[12px] text-muted-foreground">{v.texto}</p>}
      </div>
      <MiniLinea actual={actual} comparacion={comp} etiqueta={`${m.nombre} por día`} />
    </div>
  );
}

function MiniLinea({ actual, comparacion, etiqueta }: { actual: number[]; comparacion: number[] | null; etiqueta: string }) {
  const n = actual.length;
  const todos = [...actual, ...(comparacion ?? [])];
  const max = Math.max(1e-9, ...todos);
  const min = Math.min(0, ...todos);
  const camino = (v: number[]) =>
    v.map((y, i) => `${i === 0 ? "M" : "L"}${n <= 1 ? 50 : (i / (n - 1)) * 100},${40 - ((y - min) / (max - min)) * 36 - 2}`).join(" ");
  return (
    <svg role="img" aria-label={etiqueta} viewBox="0 0 100 40" preserveAspectRatio="none" className="h-10 w-full overflow-visible">
      {comparacion && (
        <path d={camino(comparacion)} fill="none" stroke={COLOR_COMPARACION} strokeWidth={1.5} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      )}
      <path d={camino(actual)} fill="none" stroke={ROJO} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Linea({ r, moneda, idioma }: { r: Resultado } & Comun) {
  const datos = useMemo(() => seriesDe(r, () => true), [r]);
  const m = r.columnas.find((c) => c.tipo === "metrica")!;
  const v = r.totalesComparacion ? variacion(r.totales[0], r.totalesComparacion[0]) : null;
  if (!datos) return null;
  return (
    <div>
      <p className="mb-3 flex flex-wrap items-baseline gap-x-2">
        <span className="cifras text-2xl font-semibold tracking-tight">{formatear(r.totales[0], m.formato, moneda, idioma)}</span>
        {v && <span className="cifras text-[12px] text-muted-foreground">{v.texto}</span>}
      </p>
      <Grafica
        datos={datos}
        tipo="linea"
        modo="simple"
        comparacion
        leyenda
        moneda={moneda}
        idioma={idioma}
        etiquetaActual={textoRango(r.periodo)}
        etiquetaComparacion={r.comparacion ? textoRango(r.comparacion) : null}
        alto={150}
      />
    </div>
  );
}

function Lista({ r, vacio, moneda, idioma }: { r: Resultado; vacio: string | null } & Comun) {
  const m = r.columnas.find((c) => c.tipo === "metrica")!;
  const filas = r.filas.filter((f) => (f.valores[0] ?? 0) !== 0);
  if (filas.length === 0) return <p className="text-sm text-muted-foreground">{vacio ?? "No hay datos en este periodo."}</p>;
  return (
    <ListaDimension
      filas={filas.map((f) => ({ etiqueta: f.dimensiones.map((d) => d.etiqueta).join(" · "), valor: f.valores[0] }))}
      formato={m.formato}
      moneda={moneda}
      idioma={idioma}
    />
  );
}

/** Sesiones y conversión por fuente, cruzadas con las ventas atribuidas a esa fuente. */
function Canales({ sesiones, ventas, moneda, idioma }: { sesiones: Resultado; ventas: Resultado | null } & Comun) {
  const porFuente = new Map((ventas?.filas ?? []).map((f) => [f.dimensiones[0].valor, f.valores]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-[13px]">
        <thead className="text-left text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="py-2 pr-3 font-medium">
              Fuente
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Sesiones
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Sesiones con compra
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Tasa de conversión
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Ventas atribuidas
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              Pedidos
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {sesiones.filas.map((f) => {
            const v = porFuente.get(f.dimensiones[0].valor);
            return (
              <tr key={String(f.dimensiones[0].valor)}>
                <td className="py-2 pr-3">{f.dimensiones[0].etiqueta}</td>
                <td className="cifras px-3 py-2 text-right">{formatear(f.valores[0], "numero", moneda, idioma)}</td>
                <td className="cifras px-3 py-2 text-right">{formatear(f.valores[1], "numero", moneda, idioma)}</td>
                <td className="cifras px-3 py-2 text-right">{formatear(f.valores[2], "porcentaje", moneda, idioma)}</td>
                <td className="cifras px-3 py-2 text-right">{formatear(v?.[0] ?? 0, "dinero", moneda, idioma)}</td>
                <td className="cifras py-2 pl-3 text-right">{formatear(v?.[1] ?? 0, "numero", moneda, idioma)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sesiones.filas.length === 0 && <p className="py-4 text-sm text-muted-foreground">No hay sesiones en este periodo.</p>}
      <p className="mt-2 text-[12px] text-muted-foreground">
        Sin gasto ni ROAS: Konpify no conoce lo que inviertes en anuncios.
        {porFuente.size === 0 || [...porFuente.keys()].every((k) => k === null)
          ? " Las ventas se atribuyen cuando el pedido nace en el checkout (bloque 6)."
          : ""}
      </p>
    </div>
  );
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** Tabla de cohortes: cada celda, la parte de la cohorte que compró ese mes (rojo de claro a oscuro). */
function Cohortes({ c }: { c: NonNullable<DatosTarjeta["cohortes"]> }) {
  if (c.cohortes.length === 0) return <p className="text-sm text-muted-foreground">Aún no hay clientes con pedidos en este periodo.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-separate border-spacing-0.5 text-[12px]">
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Primera compra
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              Clientes
            </th>
            {Array.from({ length: c.maxMeses }, (_, k) => (
              <th key={k} scope="col" className="px-2 py-1.5 text-center font-medium">
                Mes {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {c.cohortes.map((fila) => {
            const [a, m] = fila.mes.split("-").map(Number);
            return (
              <tr key={fila.mes}>
                <th scope="row" className="px-2 py-1.5 text-left font-medium">
                  {MESES[m - 1]} {a}
                </th>
                <td className="cifras px-2 py-1.5 text-right">{fila.clientes}</td>
                {Array.from({ length: c.maxMeses }, (_, k) => {
                  const celda = fila.meses[k];
                  if (!celda) return <td key={k} />;
                  // Rojo de marca mezclado con blanco del 12 % al 85 %: el texto negro pasa 4,8:1 en todo
                  // el tramo (el blanco nunca llega a 4,5:1), así que el texto es siempre oscuro.
                  return (
                    <td
                      key={k}
                      title={`${celda.clientes} de ${fila.clientes} clientes`}
                      className="cifras rounded px-2 py-1.5 text-center text-foreground"
                      style={{ background: celda.tasa > 0 ? `color-mix(in srgb, ${ROJO} ${Math.round(12 + celda.tasa * 73)}%, white)` : "var(--muted)" }}
                    >
                      {(celda.tasa * 100).toLocaleString("es-ES", { maximumFractionDigits: 0 })} %
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** «Ver datos»: la misma información en una tabla. */
function TablaDatos({ r, moneda, idioma }: { r: Resultado } & Comun) {
  const dims = r.columnas.filter((c) => c.tipo === "dimension");
  const mets = r.columnas.filter((c) => c.tipo === "metrica");
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-[12px]">
        <thead className="sticky top-0 bg-card text-left text-muted-foreground">
          <tr className="border-b">
            {dims.map((d) => (
              <th key={d.id} scope="col" className="py-1.5 pr-3 font-medium">
                {d.nombre}
              </th>
            ))}
            {mets.map((m) => (
              <th key={m.id} scope="col" className="py-1.5 pl-3 text-right font-medium">
                {m.nombre}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {dims.length === 0 ? (
            <tr>
              {mets.map((m, i) => (
                <td key={m.id} className="cifras py-1.5 pl-3 text-right">
                  {formatear(r.totales[i], m.formato, moneda, idioma)}
                </td>
              ))}
            </tr>
          ) : (
            r.filas.map((f, k) => (
              <tr key={k}>
                {f.dimensiones.map((d, i) => (
                  <td key={i} className="py-1.5 pr-3">
                    {d.etiqueta}
                  </td>
                ))}
                {mets.map((m, i) => (
                  <td key={m.id} className="cifras py-1.5 pl-3 text-right">
                    {formatear(f.valores[i], m.formato, moneda, idioma)}
                    {f.comparacion && <span className="ml-1.5 text-muted-foreground">{variacion(f.valores[i], f.comparacion[i])?.texto ?? ""}</span>}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
