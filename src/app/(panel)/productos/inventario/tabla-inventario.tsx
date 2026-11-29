"use client";

import { ChevronRightIcon, ImageIcon, SearchIcon, WarehouseIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ajustarExistenciasLote } from "@/lib/catalogo/acciones-productos";
import { cn } from "@/lib/utils";

export type FilaInventario = {
  id: string;
  producto_id: string;
  producto: string;
  imagen: string | null;
  variante: string;
  sku: string | null;
  disponible: number;
  vende_sin_existencias: boolean;
};

type Grupo = { id: string; nombre: string; imagen: string | null; variantes: FilaInventario[] };

const entero = (t: string) => (/^-?\d{1,9}$/.test(t.trim()) ? Number(t.trim()) : null);

export function TablaInventario({ filas }: { filas: FilaInventario[] }) {
  const [busqueda, setBusqueda] = useState("");
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

  const grupos = useMemo(() => {
    const mapa = new Map<string, Grupo>();
    for (const f of filas) {
      const g = mapa.get(f.producto_id) ?? { id: f.producto_id, nombre: f.producto, imagen: f.imagen, variantes: [] };
      g.variantes.push(f);
      mapa.set(f.producto_id, g);
    }
    const q = busqueda.trim().toLowerCase();
    const todos = [...mapa.values()];
    return q ? todos.filter((g) => `${g.nombre} ${g.variantes.map((v) => `${v.variante} ${v.sku ?? ""}`).join(" ")}`.toLowerCase().includes(q)) : todos;
  }, [filas, busqueda]);

  if (filas.length === 0) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <WarehouseIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">No hay productos con seguimiento de inventario</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">Activa «Hacer seguimiento de la cantidad» en un producto para verlo aquí.</p>
      </section>
    );
  }

  const conVariantes = grupos.filter((g) => g.variantes.length > 1);
  const todoAbierto = conVariantes.length > 0 && conVariantes.every((g) => abiertos.has(g.id));
  const alternar = (id: string) =>
    setAbiertos((a) => {
      const n = new Set(a);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          aria-label="Buscar en el inventario"
          placeholder="Buscar por producto, variante o SKU"
          className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
        {conVariantes.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setAbiertos(todoAbierto ? new Set() : new Set(conVariantes.map((g) => g.id)))}
          >
            {todoAbierto ? "Plegar todo" : "Desplegar todo"}
          </Button>
        )}
      </div>
      <table className="w-full min-w-[640px] table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-32" />
          <col className="w-[300px]" />
        </colgroup>
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2.5 font-medium">Producto</th>
            <th className="px-2 py-2.5 font-medium">SKU</th>
            <th className="px-2 py-2.5 pr-4 font-medium">Disponible</th>
          </tr>
        </thead>
        {grupos.map((g) => (
          <GrupoProducto key={`${g.id}:${g.variantes.map((v) => v.disponible).join()}`} grupo={g} abierto={abiertos.has(g.id)} alAlternar={() => alternar(g.id)} />
        ))}
      </table>
      {grupos.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted-foreground">Ningún producto coincide con la búsqueda.</p>}
    </section>
  );
}

function GrupoProducto({ grupo, abierto, alAlternar }: { grupo: Grupo; abierto: boolean; alAlternar: () => void }) {
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(grupo.variantes.map((v) => [v.id, String(v.disponible)])));
  const [guardando, empezar] = useTransition();
  const unica = grupo.variantes.length === 1;

  // El total sigue lo que hay escrito en cada variante, aunque aún no se haya guardado.
  const total = grupo.variantes.reduce((s, v) => s + (entero(valores[v.id] ?? "") ?? v.disponible), 0);
  const cambios = grupo.variantes.filter((v) => (valores[v.id] ?? "").trim() !== String(v.disponible));
  const invalidos = cambios.some((v) => entero(valores[v.id]) === null);
  const agotadas = grupo.variantes.filter((v) => !v.vende_sin_existencias && (entero(valores[v.id] ?? "") ?? v.disponible) <= 0).length;

  const guardar = () => {
    if (invalidos) return void toast.error("Escribe números enteros.");
    empezar(async () => {
      const r = await ajustarExistenciasLote(cambios.map((v) => ({ variante: v.id, cantidad: entero(valores[v.id])! })));
      if (r.error) toast.error(r.error);
      else toast.success(cambios.length === 1 ? "Cantidad actualizada" : `${cambios.length} variantes actualizadas`);
    });
  };
  const descartar = () => setValores(Object.fromEntries(grupo.variantes.map((v) => [v.id, String(v.disponible)])));

  const campo = (v: FilaInventario, etiqueta: string) => (
    <Input
      aria-label={`Disponible de ${etiqueta}`}
      inputMode="numeric"
      value={valores[v.id] ?? ""}
      onChange={(e) => setValores((x) => ({ ...x, [v.id]: e.target.value }))}
      onKeyDown={(e) => {
        if (e.key === "Enter" && cambios.length) {
          e.preventDefault();
          guardar();
        }
      }}
      className={cn("cifras h-8 w-24 bg-white text-base md:text-sm", (entero(valores[v.id] ?? "") ?? 1) <= 0 && !v.vende_sin_existencias && "text-rojo-texto")}
    />
  );

  const botones = cambios.length > 0 && (
    <span className="flex gap-1.5">
      <Button type="button" size="sm" disabled={guardando || invalidos} onClick={guardar}>
        {guardando ? "Guardando…" : cambios.length > 1 ? `Guardar (${cambios.length})` : "Guardar"}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={guardando} onClick={descartar}>
        Descartar
      </Button>
    </span>
  );

  return (
    <tbody className="border-b last:border-b-0">
      <tr className={cn(!unica && "cursor-pointer hover:bg-muted/40")} onClick={unica ? undefined : alAlternar}>
        <td className="px-4 py-2.5">
          <span className="flex items-center gap-2.5">
            {unica ? (
              <span aria-hidden className="w-5" />
            ) : (
              <button
                type="button"
                aria-expanded={abierto}
                aria-label={`${abierto ? "Plegar" : "Desplegar"} variantes de ${grupo.nombre}`}
                onClick={(e) => {
                  e.stopPropagation();
                  alAlternar();
                }}
                className="flex size-5 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRightIcon className={cn("size-4 transition-transform duration-150", abierto && "rotate-90")} aria-hidden />
              </button>
            )}
            <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
              {grupo.imagen ? (
                // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
                <img src={grupo.imagen} alt="" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-4" aria-hidden />
              )}
            </span>
            <span className="min-w-0">
              <Link href={`/productos/${grupo.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">
                {grupo.nombre}
              </Link>
              {!unica && (
                <span className="block text-[13px] text-muted-foreground">
                  {grupo.variantes.length} variantes{agotadas > 0 && ` · ${agotadas} sin existencias`}
                </span>
              )}
            </span>
          </span>
        </td>
        <td className="px-2 py-2.5 font-mono text-[13px] text-muted-foreground">{unica ? grupo.variantes[0].sku || "—" : ""}</td>
        <td className="px-2 py-2.5 pr-4" onClick={(e) => e.stopPropagation()}>
          {unica ? (
            <span className="flex flex-wrap items-center gap-2">
              {campo(grupo.variantes[0], grupo.nombre)}
              {botones}
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <span className={cn("cifras inline-flex h-8 min-w-24 items-center font-semibold", total <= 0 && "text-rojo-texto")} aria-live="polite">
                {total} <span className="ml-1 font-normal text-muted-foreground">en total</span>
              </span>
              {!abierto && botones}
            </span>
          )}
        </td>
      </tr>
      {!unica &&
        abierto &&
        grupo.variantes.map((v, i) => (
          <tr key={v.id} className="bg-muted/25">
            <td className="py-2 pr-2 pl-[4.75rem] text-[13px]">{v.variante}</td>
            <td className="px-2 py-2 font-mono text-[13px] text-muted-foreground">{v.sku || "—"}</td>
            <td className="px-2 py-2 pr-4">
              <span className="flex flex-wrap items-center gap-2">
                {campo(v, `${grupo.nombre} ${v.variante}`)}
                {i === grupo.variantes.length - 1 && botones}
              </span>
            </td>
          </tr>
        ))}
    </tbody>
  );
}
