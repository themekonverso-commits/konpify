"use client";

import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, DownloadIcon, PrinterIcon, RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Resultado } from "@/lib/informes/motor";
import type { Catalogo } from "@/lib/informes/registro";
import { codificar, consultaDe, csvDeResultado, enMinuscula, formatear, resolverRango, seriesDe, variacion, type EstadoInforme } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";
import { registrarVista } from "@/lib/informes/acciones";
import { AccionesInforme, type InformeAbierto } from "./acciones-informe";
import { Editor } from "./editor";
import { esAvanzada, requisitoVista } from "@/lib/informes/avanzadas";
import { Arbol, Calendario, Cascada, Dispersion, Embudo, MapaRfm } from "./avanzadas";
import { Cifras, Grafica, ListaDimension } from "./grafica";
import { SelectorComparacion } from "./selector-comparacion";
import { SelectorFechas, textoRango } from "./selector-fechas";

const AUTO_MS = 60_000;

type Props = {
  informe: InformeAbierto;
  /** Lo que hay guardado (o la definición del predefinido): con esto se sabe si hay cambios. */
  guardado: EstadoInforme;
  inicial: EstadoInforme;
  resultadoInicial: Resultado | null;
  errorInicial: string | null;
  hoy: string;
  catalogo: Catalogo;
  moneda: string;
  idioma: string;
};

/**
 * Pantalla de informe (fase C). El estado vive en la URL (?q=…), así un informe se puede
 * guardar en favoritos o compartir. Cada cambio vuelve a pedir los datos a /api/panel/informes.
 */
export function PantallaInforme({ informe, guardado, inicial, resultadoInicial, errorInicial, hoy, catalogo, moneda, idioma }: Props) {
  const [estado, setEstado] = useState(inicial);
  const [resultado, setResultado] = useState(resultadoInicial);
  const [error, setError] = useState(errorInicial);
  const [cargando, setCargando] = useState(false);
  const [auto, setAuto] = useState(false);
  const [actualizado, setActualizado] = useState<string | null>(null);
  const peticion = useRef<AbortController | null>(null);
  const primera = useRef(true);
  const cat = catalogo[estado.conjunto];
  const [base, setBase] = useState(guardado);
  const cambios = codificar(estado) !== codificar(base);

  useEffect(() => {
    if (informe.clave) void registrarVista(informe.clave);
  }, [informe.clave]);

  const cargar = useCallback(
    async (e: EstadoInforme) => {
      peticion.current?.abort();
      const control = new AbortController();
      peticion.current = control;
      setCargando(true);
      try {
        const r = await fetch("/api/panel/informes", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(consultaDe(e, hoy)),
          signal: control.signal,
        });
        const j = await r.json();
        if (!r.ok) {
          setError(j.error ?? "No se pudo cargar el informe.");
        } else {
          setResultado(j as Resultado);
          setError(null);
          setActualizado(new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }));
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") setError("Sin conexión. Inténtalo de nuevo.");
      } finally {
        if (peticion.current === control) setCargando(false);
      }
    },
    [hoy],
  );

  // Cada cambio: URL + datos. La primera vez ya vienen del servidor.
  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    window.history.replaceState(null, "", `?q=${codificar(estado)}`);
    void cargar(estado);
  }, [estado, cargar]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => !document.hidden && void cargar(estado), AUTO_MS);
    return () => clearInterval(id);
  }, [auto, estado, cargar]);

  const periodo = resolverRango(estado.rango, hoy);
  const metricas = resultado?.columnas.filter((c) => c.tipo === "metrica") ?? [];
  const dims = resultado?.columnas.filter((c) => c.tipo === "dimension") ?? [];
  const datos = useMemo(() => (resultado ? seriesDe(resultado, (id) => cat?.metricas[id]?.sumable ?? false) : null), [resultado, cat]);
  const titulo = `${cat?.nombre ?? "Informe"}${dims.length ? ` por ${dims.map((d) => enMinuscula(d.nombre)).join(" y ")}` : ""}`;

  const ordenar = (campo: string) => {
    const dir = estado.orden?.campo === campo && estado.orden.dir === "desc" ? "asc" : "desc";
    setEstado({ ...estado, orden: { campo, dir } });
  };

  const exportar = () => {
    if (!resultado) return;
    const blob = new Blob([csvDeResultado(resultado, moneda)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `informe-${estado.conjunto}-${resultado.periodo.desde}-${resultado.periodo.hasta}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const tipo = estado.vista.tipo;
  const xy = tipo === "linea" || tipo === "area" || tipo === "barras" || tipo === "barras_h";
  const requisito = requisitoVista(estado, cat);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/estadisticas/informes" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon aria-hidden className="size-4" /> Todos los informes
        </Link>
        <div className="flex items-center gap-2">
          {cambios && informe.tipo !== "nuevo" && <span className="text-[12px] text-muted-foreground">Cambios sin guardar</span>}
          <AccionesInforme informe={informe} estado={estado} cambios={cambios} alGuardar={() => setBase(estado)} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <SelectorFechas rango={estado.rango} hoy={hoy} alCambiar={(rango) => setEstado({ ...estado, rango })} />
        <SelectorComparacion valor={estado.comparar} periodo={periodo} hoy={hoy} alCambiar={(comparar) => setEstado({ ...estado, comparar })} />
        <Editor estado={estado} catalogo={catalogo} alCambiar={setEstado} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-4 accent-[#DE2A2A]" />
            Actualizar cada minuto
          </label>
          <Button variant="outline" size="sm" onClick={() => void cargar(estado)} aria-label="Actualizar ahora">
            <RefreshCwIcon aria-hidden className={cn("size-4", cargando && "animate-spin motion-reduce:animate-none")} />
          </Button>
          <Button variant="outline" size="sm" onClick={exportar} disabled={!resultado}>
            <DownloadIcon aria-hidden /> Exportar
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <PrinterIcon aria-hidden /> Imprimir
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-primary/30 bg-rojo-suave px-5 py-3 text-sm text-rojo-texto">
          {error}
        </p>
      )}

      {resultado && (
        <section className={cn("rounded-xl border bg-card p-5 shadow-xs transition-opacity md:p-6", cargando && "opacity-60")} aria-busy={cargando}>
          <header className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">{titulo}</h2>
              <p className="text-[13px] text-muted-foreground">
                {textoRango(resultado.periodo)}
                {resultado.comparacion && ` · comparado con ${textoRango(resultado.comparacion)}`}
              </p>
            </div>
            <p className="text-[12px] text-muted-foreground" aria-live="polite">
              {cargando ? "Actualizando…" : actualizado ? `Actualizado a las ${actualizado}` : null}
            </p>
          </header>

          {esAvanzada(tipo) ? (
            requisito ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 text-[13px]">
                <p className="text-muted-foreground">{requisito.mensaje}</p>
                {requisito.arreglo && (
                  <Button size="sm" variant="outline" onClick={() => setEstado({ ...estado, ...requisito.arreglo!.cambios })}>
                    {requisito.arreglo.texto}
                  </Button>
                )}
              </div>
            ) : tipo === "calendario" ? (
              <Calendario r={resultado} moneda={moneda} idioma={idioma} />
            ) : tipo === "cascada" ? (
              <Cascada r={resultado} moneda={moneda} idioma={idioma} />
            ) : tipo === "arbol" ? (
              <Arbol r={resultado} moneda={moneda} idioma={idioma} />
            ) : tipo === "dispersion" ? (
              <Dispersion r={resultado} moneda={moneda} idioma={idioma} />
            ) : tipo === "embudo" ? (
              <Embudo r={resultado} moneda={moneda} idioma={idioma} />
            ) : (
              <MapaRfm r={resultado} moneda={moneda} idioma={idioma} />
            )
          ) : tipo === "tabla" ? null : tipo === "kpi" || tipo === "lista_metrica" || !datos ? (
            tipo === "lista_metrica" ? (
              <ul className="divide-y rounded-lg border">
                {metricas.map((m, i) => {
                  const v = resultado.totalesComparacion ? variacion(resultado.totales[i], resultado.totalesComparacion[i]) : null;
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                      <span title={m.formula}>{m.nombre}</span>
                      <span className="cifras">
                        <span className="font-semibold">{formatear(resultado.totales[i], m.formato, moneda, idioma)}</span>
                        {v && <span className="ml-2 text-muted-foreground">{v.texto}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Cifras
                metricas={metricas}
                totales={resultado.totales}
                totalesComparacion={resultado.totalesComparacion}
                moneda={moneda}
                idioma={idioma}
                variacionDe={variacion}
              />
            )
          ) : tipo === "lista_dimension" ? (
            <ListaDimension
              filas={resultado.filas.map((f) => ({ etiqueta: f.dimensiones.map((d) => d.etiqueta).join(" · "), valor: f.valores[0] }))}
              formato={metricas[0]?.formato}
              moneda={moneda}
              idioma={idioma}
            />
          ) : xy ? (
            <>
              <Grafica
                datos={datos}
                tipo={tipo}
                modo={estado.vista.modo}
                comparacion={estado.vista.comparacion}
                leyenda={estado.vista.leyenda}
                moneda={moneda}
                idioma={idioma}
                etiquetaActual={textoRango(resultado.periodo)}
                etiquetaComparacion={resultado.comparacion ? textoRango(resultado.comparacion) : null}
              />
              {datos.fueraDeGrafica.length > 0 && (
                <p className="mt-3 text-[12px] text-muted-foreground">
                  En la tabla, no en la gráfica: {datos.fueraDeGrafica.join(", ")} (otra unidad o una media frente a un total: nunca mezclamos escalas en un
                  eje).
                </p>
              )}
              {datos.agrupadoEnOtros > 0 && <p className="mt-1 text-[12px] text-muted-foreground">«Otros» agrupa {datos.agrupadoEnOtros} valores más.</p>}
            </>
          ) : null}

          <Tabla resultado={resultado} estado={estado} ordenar={ordenar} moneda={moneda} idioma={idioma} separada={tipo !== "tabla"} />
        </section>
      )}
    </div>
  );
}

function Tabla({
  resultado,
  estado,
  ordenar,
  moneda,
  idioma,
  separada,
}: {
  resultado: Resultado;
  estado: EstadoInforme;
  ordenar: (c: string) => void;
  moneda: string;
  idioma: string;
  separada: boolean;
}) {
  const dims = resultado.columnas.filter((c) => c.tipo === "dimension");
  const mets = resultado.columnas.filter((c) => c.tipo === "metrica");
  const orden = (id: string) => (estado.orden?.campo === id ? (estado.orden.dir === "desc" ? "descending" : "ascending") : "none");

  return (
    <div className={cn("overflow-x-auto", separada && "mt-6 border-t pt-4")}>
      <table className="w-full text-[13px]">
        <caption className="sr-only">Datos del informe</caption>
        <thead className="text-left text-muted-foreground">
          <tr className="border-b">
            {resultado.columnas.map((c) => (
              <th key={c.id} scope="col" aria-sort={orden(c.id)} className={cn("px-3 py-2 font-medium", c.tipo === "metrica" && "text-right")}>
                <button
                  type="button"
                  onClick={() => ordenar(c.id)}
                  title={c.formula ? `${c.descripcion}\nFórmula: ${c.formula}` : undefined}
                  className={cn(
                    "inline-flex items-center gap-1 rounded hover:text-foreground print:pointer-events-none",
                    c.tipo === "metrica" && "flex-row-reverse",
                  )}
                >
                  {c.nombre}
                  <Flecha orden={estado.orden} id={c.id} />
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {estado.vista.resumen && (
            <tr className="bg-muted/40 font-semibold">
              {dims.length > 0 && (
                <th scope="row" colSpan={dims.length} className="px-3 py-2.5 text-left">
                  Resumen
                </th>
              )}
              {mets.map((c, i) => (
                <td key={c.id} className="cifras px-3 py-2.5 text-right">
                  {formatear(resultado.totales[i], c.formato, moneda, idioma)}
                  {resultado.totalesComparacion && <Cambio actual={resultado.totales[i]} anterior={resultado.totalesComparacion[i]} />}
                </td>
              ))}
            </tr>
          )}
          {resultado.filas.map((f, k) => (
            <tr key={k}>
              {f.dimensiones.map((d, i) => (
                <td key={i} className={cn("px-3 py-2", d.valor === null && "text-muted-foreground")}>
                  {d.etiqueta}
                </td>
              ))}
              {mets.map((c, i) => (
                <td key={c.id} className="cifras px-3 py-2 text-right">
                  {formatear(f.valores[i], c.formato, moneda, idioma)}
                  {f.comparacion && <Cambio actual={f.valores[i]} anterior={f.comparacion[i]} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {resultado.filas.length === 0 && dims.length > 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No hay datos en este periodo.</p>}
      {resultado.truncado && (
        <p className="px-3 pt-3 text-[12px] text-muted-foreground">Se muestran las primeras {resultado.filas.length} filas. El resumen cuenta todas.</p>
      )}
    </div>
  );
}

function Flecha({ orden, id }: { orden: EstadoInforme["orden"]; id: string }) {
  if (orden?.campo !== id) return null;
  return orden.dir === "desc" ? <ArrowDownIcon aria-hidden className="size-3" /> : <ArrowUpIcon aria-hidden className="size-3" />;
}

/** Variación bajo la cifra. Solo texto y flecha: el color no lleva el significado. */
function Cambio({ actual, anterior }: { actual: number | null; anterior: number | null }) {
  const v = variacion(actual, anterior);
  if (!v) return null;
  return <span className="block text-[11px] font-normal text-muted-foreground">{v.texto}</span>;
}
