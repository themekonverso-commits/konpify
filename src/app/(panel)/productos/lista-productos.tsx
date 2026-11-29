"use client";

import { ImageIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Pastilla, type TonoPastilla } from "@/components/panel/pastilla";
import { cambiarEstadoProductos } from "@/lib/catalogo/acciones-productos";
import { NOMBRE_ESTADO, type EstadoProducto } from "@/lib/catalogo/esquemas";
import { cn } from "@/lib/utils";

type Fila = {
  id: string;
  title: string;
  status: EstadoProducto;
  vendor: string;
  product_type: string;
  imagen: string | null;
  variantes: number;
  existencias: number;
  tracks_inventory: boolean;
};

const TONO: Record<EstadoProducto, TonoPastilla> = { active: "hecho", draft: "neutro", archived: "neutro", unlisted: "atencion" };
const PESTANAS = [
  { valor: "", texto: "Todos" },
  { valor: "active", texto: "Activos" },
  { valor: "draft", texto: "Borradores" },
  { valor: "archived", texto: "Archivados" },
];

export function BuscadorProductos({ q, estado }: { q: string; estado: string }) {
  const router = useRouter();
  const ruta = usePathname();
  const params = useSearchParams();
  const [texto, setTexto] = useState(q);
  const [, empezar] = useTransition();

  function ir(cambios: Record<string, string>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(cambios)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    empezar(() => router.replace(`${ruta}${sp.size ? `?${sp}` : ""}`));
  }

  return (
    <div className="border-b">
      <div className="flex gap-1 overflow-x-auto px-2 pt-2" role="tablist" aria-label="Filtrar por estado">
        {PESTANAS.map((p) => (
          <button
            key={p.valor}
            role="tab"
            aria-selected={estado === p.valor}
            onClick={() => ir({ estado: p.valor })}
            className={cn(
              "h-8 shrink-0 rounded-lg px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              estado === p.valor ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
            )}
          >
            {p.texto}
          </button>
        ))}
      </div>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          ir({ q: texto.trim() });
        }}
        className="flex items-center gap-2 px-3 py-2"
      >
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="search"
          aria-label="Buscar productos"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por título, proveedor, etiqueta o SKU"
          className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
      </form>
    </div>
  );
}

export function TablaProductos({ productos, hayFiltros }: { productos: Fila[]; hayFiltros: boolean }) {
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [trabajando, empezar] = useTransition();
  const todos = productos.length > 0 && elegidos.length === productos.length;

  if (productos.length === 0) {
    return (
      <div className="px-5 py-12 text-center">
        <p className="text-sm font-medium">No hay productos que coincidan</p>
        {hayFiltros && (
          <Link href="/productos" className="mt-1 inline-block text-[13px] font-medium text-rojo-texto hover:underline">
            Borrar búsqueda y filtros
          </Link>
        )}
      </div>
    );
  }

  const enBloque = (estado: "active" | "draft" | "archived") =>
    empezar(async () => {
      const r = await cambiarEstadoProductos(elegidos, estado);
      if (r.error) toast.error(r.error);
      else {
        toast.success(`${elegidos.length} producto${elegidos.length === 1 ? "" : "s"} actualizado${elegidos.length === 1 ? "" : "s"}`);
        setElegidos([]);
      }
    });

  return (
    <div className="overflow-x-auto">
      {elegidos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
          <span className="text-[13px] font-medium">{elegidos.length} seleccionado{elegidos.length === 1 ? "" : "s"}</span>
          <div className="ml-auto flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => enBloque("active")}>Activar</Button>
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => enBloque("draft")}>Pasar a borrador</Button>
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => enBloque("archived")}>Archivar</Button>
          </div>
        </div>
      )}
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="w-10 px-3 py-2">
              <Checkbox
                aria-label="Seleccionar todos"
                checked={todos ? true : elegidos.length ? "indeterminate" : false}
                onCheckedChange={(v) => setElegidos(v ? productos.map((p) => p.id) : [])}
              />
            </th>
            <th className="px-2 py-2 font-medium">Producto</th>
            <th className="px-2 py-2 font-medium">Estado</th>
            <th className="px-2 py-2 font-medium">Inventario</th>
            <th className="px-2 py-2 font-medium">Tipo</th>
            <th className="px-2 py-2 pr-4 font-medium">Proveedor</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {productos.map((p) => (
            <tr key={p.id} className={cn("hover:bg-muted/40", elegidos.includes(p.id) && "bg-rojo-suave/30")}>
              <td className="px-3 py-2">
                <Checkbox
                  aria-label={`Seleccionar ${p.title}`}
                  checked={elegidos.includes(p.id)}
                  onCheckedChange={(v) => setElegidos((x) => (v ? [...x, p.id] : x.filter((id) => id !== p.id)))}
                />
              </td>
              <td className="px-2 py-2">
                <Link href={`/productos/${p.id}`} className="flex items-center gap-2.5 font-medium outline-none hover:underline focus-visible:underline">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                    {p.imagen ? (
                      // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
                      <img src={p.imagen} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-4" aria-hidden />
                    )}
                  </span>
                  <span className="line-clamp-2">{p.title}</span>
                </Link>
              </td>
              <td className="px-2 py-2">
                <Pastilla tono={TONO[p.status]}>{NOMBRE_ESTADO[p.status]}</Pastilla>
              </td>
              <td className={cn("cifras px-2 py-2", p.tracks_inventory && p.existencias <= 0 ? "text-rojo-texto" : "text-muted-foreground")}>
                {p.tracks_inventory
                  ? `${p.existencias} en existencias${p.variantes > 1 ? ` · ${p.variantes} variantes` : ""}`
                  : "Sin seguimiento"}
              </td>
              <td className="px-2 py-2 text-muted-foreground">{p.product_type || "—"}</td>
              <td className="px-2 py-2 pr-4 text-muted-foreground">{p.vendor || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
