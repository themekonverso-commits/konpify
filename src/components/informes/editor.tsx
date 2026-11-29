"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { Catalogo } from "@/lib/informes/registro";
import { INICIAL, MODOS_BARRAS, TIPOS_VISTA, type EstadoInforme, type ModoBarras, type TipoVista } from "@/lib/informes/vista";
import type { IdConjunto } from "@/lib/informes/registro";
import { cn } from "@/lib/utils";

const OPERADORES: Record<string, string> = { es: "es", no_es: "no es", contiene: "contiene", no_contiene: "no contiene", vacio: "está vacío", no_vacio: "no está vacío" };
const MAX_METRICAS = 15;

const selectClase = "h-9 w-full rounded-lg border bg-background px-2 text-[13px]";

/** Editor de controles: conjunto, métricas, dimensiones, filtros y visualización. Aplica al momento. */
export function Editor({ estado, catalogo, alCambiar }: { estado: EstadoInforme; catalogo: Catalogo; alCambiar: (e: EstadoInforme) => void }) {
  const c = catalogo[estado.conjunto];
  const set = (parcial: Partial<EstadoInforme>) => alCambiar({ ...estado, ...parcial });
  const [buscar, setBuscar] = useState("");

  const mover = (i: number, d: -1 | 1) => {
    const m = [...estado.metricas];
    [m[i], m[i + d]] = [m[i + d], m[i]];
    set({ metricas: m });
  };
  const disponibles = Object.entries(c.metricas).filter(
    ([id, m]) => !estado.metricas.includes(id) && (`${m.nombre} ${m.formula}`.toLowerCase().includes(buscar.toLowerCase())),
  );

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <SlidersHorizontalIcon aria-hidden className="size-4" /> Editar informe
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Editar informe</SheetTitle>
          <SheetDescription>Los cambios se aplican al momento.</SheetDescription>
        </SheetHeader>

        <div className="grid gap-6 px-4 pb-8">
          <Seccion titulo="Datos">
            <select
              aria-label="Conjunto de datos"
              className={selectClase}
              value={estado.conjunto}
              onChange={(e) => {
                const id = e.target.value as IdConjunto;
                alCambiar({ ...estado, conjunto: id, ...INICIAL[id], filtros: [], orden: undefined });
              }}
            >
              {Object.entries(catalogo).map(([id, x]) => (
                <option key={id} value={id}>
                  {x.nombre}
                </option>
              ))}
            </select>
            <p className="text-[12px] text-muted-foreground">{c.descripcion}</p>
          </Seccion>

          <Seccion titulo="Métricas" detalle="La primera manda en la gráfica.">
            <ol className="grid gap-1">
              {estado.metricas.map((id, i) => {
                const m = c.metricas[id];
                return (
                  <li key={id} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 text-[13px]">
                      {m?.nombre ?? id}
                      {m && <span className="block truncate font-mono text-[11px] text-muted-foreground">{m.formula}</span>}
                    </span>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Subir ${m?.nombre}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Bajar ${m?.nombre}`} disabled={i === estado.metricas.length - 1} onClick={() => mover(i, 1)}>
                      <ArrowDownIcon aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={`Quitar ${m?.nombre}`}
                      disabled={estado.metricas.length === 1}
                      onClick={() => set({ metricas: estado.metricas.filter((x) => x !== id), orden: estado.orden?.campo === id ? undefined : estado.orden })}
                    >
                      <XIcon aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ol>
            {estado.metricas.length < MAX_METRICAS && (
              <details className="rounded-lg border">
                <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-2 text-[13px] font-medium">
                  <PlusIcon aria-hidden className="size-4" /> Añadir métrica
                </summary>
                <div className="border-t p-2">
                  <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar métrica" aria-label="Buscar métrica" className="mb-2 h-8 w-full rounded-md border px-2 text-[13px]" />
                  <ul className="grid max-h-64 gap-0.5 overflow-y-auto">
                    {disponibles.map(([id, m]) => (
                      <li key={id}>
                        <button type="button" onClick={() => set({ metricas: [...estado.metricas, id] })} className="w-full rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted">
                          {m.nombre}
                          <span className="block text-[11px] text-muted-foreground">{m.descripcion}</span>
                        </button>
                      </li>
                    ))}
                    {disponibles.length === 0 && <li className="px-2 py-1.5 text-[12px] text-muted-foreground">No hay más métricas.</li>}
                  </ul>
                </div>
              </details>
            )}
          </Seccion>

          <Seccion titulo="Dimensiones" detalle="Agrupa las filas. Una de tiempo como mucho.">
            {[0, 1, 2].map((i) => {
              if (i > estado.dimensiones.length) return null;
              const otrasTiempo = estado.dimensiones.some((d, j) => j !== i && c.dimensiones[d]?.tiempo);
              return (
                <select
                  key={i}
                  aria-label={`Dimensión ${i + 1}`}
                  className={selectClase}
                  value={estado.dimensiones[i] ?? ""}
                  onChange={(e) => {
                    const d = [...estado.dimensiones];
                    if (e.target.value) d[i] = e.target.value;
                    else d.splice(i, 1);
                    set({ dimensiones: d, orden: undefined });
                  }}
                >
                  <option value="">{i === 0 ? "Sin agrupar" : "—"}</option>
                  {Object.entries(c.dimensiones)
                    .filter(([id, d]) => id === estado.dimensiones[i] || (!estado.dimensiones.includes(id) && !(d.tiempo && otrasTiempo)))
                    .map(([id, d]) => (
                      <option key={id} value={id}>
                        {d.nombre}
                      </option>
                    ))}
                </select>
              );
            })}
          </Seccion>

          <Seccion titulo="Filtros">
            {estado.filtros.map((f, i) => {
              const d = c.dimensiones[f.dimension];
              const cambiar = (n: Partial<(typeof estado.filtros)[number]>) => set({ filtros: estado.filtros.map((x, j) => (j === i ? { ...x, ...n } : x)) });
              const sinValor = f.operador === "vacio" || f.operador === "no_vacio";
              return (
                <div key={i} className="grid gap-2 rounded-lg border p-2.5">
                  <div className="flex gap-2">
                    <select aria-label="Filtrar por" className={selectClase} value={f.dimension} onChange={(e) => cambiar({ dimension: e.target.value, valores: [] })}>
                      {Object.entries(c.dimensiones).map(([id, x]) => (
                        <option key={id} value={id}>
                          {x.nombre}
                        </option>
                      ))}
                    </select>
                    <Button variant="ghost" size="icon" aria-label="Quitar filtro" onClick={() => set({ filtros: estado.filtros.filter((_, j) => j !== i) })}>
                      <XIcon aria-hidden />
                    </Button>
                  </div>
                  <select aria-label="Condición" className={selectClase} value={f.operador} onChange={(e) => cambiar({ operador: e.target.value })}>
                    {Object.entries(OPERADORES)
                      .filter(([k]) => !(d?.etiquetas && (k === "contiene" || k === "no_contiene")))
                      .map(([k, t]) => (
                        <option key={k} value={k}>
                          {t}
                        </option>
                      ))}
                  </select>
                  {!sinValor &&
                    (d?.etiquetas ? (
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(d.etiquetas).map(([v, t]) => {
                          const marcado = f.valores.includes(v);
                          return (
                            <button
                              key={v}
                              type="button"
                              aria-pressed={marcado}
                              onClick={() => cambiar({ valores: marcado ? f.valores.filter((x) => x !== v) : [...f.valores, v] })}
                              className="rounded-md border px-2 py-1 text-[12px] aria-pressed:border-tinta aria-pressed:bg-tinta aria-pressed:text-white"
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        aria-label="Valores separados por comas"
                        placeholder="Valores separados por comas"
                        defaultValue={f.valores.join(", ")}
                        onBlur={(e) => cambiar({ valores: e.target.value.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 50) })}
                        className="h-9 rounded-lg border px-2 text-[13px]"
                      />
                    ))}
                </div>
              );
            })}
            {estado.filtros.length < 10 && (
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                onClick={() => set({ filtros: [...estado.filtros, { dimension: Object.keys(c.dimensiones).find((k) => !c.dimensiones[k].tiempo) ?? "dia", operador: "es", valores: [] }] })}
              >
                <PlusIcon aria-hidden /> Añadir filtro
              </Button>
            )}
            <p className="text-[12px] text-muted-foreground">Un filtro sin valores no se aplica hasta que elijas alguno.</p>
          </Seccion>

          <Seccion titulo="Visualización">
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(TIPOS_VISTA) as TipoVista[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={estado.vista.tipo === t}
                  onClick={() => set({ vista: { ...estado.vista, tipo: t } })}
                  className="rounded-lg border px-2.5 py-2 text-left text-[13px] aria-pressed:border-tinta aria-pressed:bg-tinta aria-pressed:text-white"
                >
                  {TIPOS_VISTA[t]}
                </button>
              ))}
            </div>
            {(estado.vista.tipo === "barras" || estado.vista.tipo === "barras_h") && (
              <div role="radiogroup" aria-label="Barras" className="flex rounded-lg border p-0.5">
                {(Object.keys(MODOS_BARRAS) as ModoBarras[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={estado.vista.modo === m}
                    onClick={() => set({ vista: { ...estado.vista, modo: m } })}
                    className={cn("flex-1 rounded-md px-2 py-1 text-[13px]", estado.vista.modo === m && "bg-tinta text-white")}
                  >
                    {MODOS_BARRAS[m]}
                  </button>
                ))}
              </div>
            )}
          </Seccion>

          <Seccion titulo="Mostrar">
            {(
              [
                ["comparacion", "Comparación en la gráfica"],
                ["leyenda", "Leyenda"],
                ["resumen", "Fila de resumen en la tabla"],
              ] as const
            ).map(([k, t]) => (
              <label key={k} className="flex items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={estado.vista[k]} onChange={(e) => set({ vista: { ...estado.vista, [k]: e.target.checked } })} className="size-4 accent-[#DE2A2A]" />
                {t}
              </label>
            ))}
          </Seccion>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Seccion({ titulo, detalle, children }: { titulo: string; detalle?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">
        {titulo}
        {detalle && <span className="ml-2 text-[12px] font-normal text-muted-foreground">{detalle}</span>}
      </h3>
      {children}
    </section>
  );
}
