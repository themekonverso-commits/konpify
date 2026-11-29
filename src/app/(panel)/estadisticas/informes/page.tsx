import { ChevronLeftIcon, ChevronRightIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { CATEGORIAS, PREDEFINIDOS, type Categoria } from "@/lib/informes/predefinidos";
import { tiendaActiva } from "@/lib/tiendas";
import { cn } from "@/lib/utils";
import { BotonFijar } from "./boton-fijar";

export const metadata: Metadata = { title: "Informes" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const POR_PAGINA = 25;

export default function Informes({ searchParams }: { searchParams: Params }) {
  return (
    <Pagina
      titulo="Informes"
      descripcion="Informes listos para usar y los que guarda tu equipo. Fija arriba los que más miras."
      acciones={
        <Button asChild>
          <Link href="/estadisticas/informes/nuevo">Crear informe</Link>
        </Button>
      }
    >
      <Suspense fallback={<div className="h-[560px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

type Fila = { clave: string; nombre: string; descripcion: string; categoria: string; creadoPor: string; fijado: boolean; vistoEn: Date | null };

const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
/** Sin tildes ni mayúsculas, para buscar «informacion» y encontrar «Información». */
const normal = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const relativo = new Intl.RelativeTimeFormat("es-ES", { numeric: "auto" });
function hace(d: Date) {
  const s = (d.getTime() - Date.now()) / 1000;
  const pasos: [Intl.RelativeTimeFormatUnit, number][] = [["second", 60], ["minute", 60], ["hour", 24], ["day", 30], ["month", 12], ["year", Infinity]];
  let v = s;
  for (const [u, max] of pasos) {
    if (Math.abs(v) < max) return relativo.format(Math.round(v), u);
    v /= max;
  }
  return "";
}

async function Lista({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const buscar = texto(sp.buscar).trim().slice(0, 100);
  const cat = texto(sp.cat);
  const orden = texto(sp.orden) === "vista" ? "vista" : "nombre";

  const { guardados, prefs, yo } = await comoUsuario(async (tx, usuario) => ({
    yo: usuario.id,
    guardados: await tx<{ id: string; name: string; description: string; created_by: string | null }[]>`
      select id, name, description, created_by from public.saved_reports where store_id = ${tienda.id}`,
    prefs: await tx<{ report_key: string; pinned: boolean; last_viewed_at: Date | null }[]>`
      select report_key, pinned, last_viewed_at from public.report_preferences where store_id = ${tienda.id}`,
  }));
  const pref = new Map(prefs.map((p) => [p.report_key, p]));

  const todas: Fila[] = [
    ...guardados.map((g) => ({
      clave: g.id,
      nombre: g.name,
      descripcion: g.description,
      categoria: "personalizado",
      creadoPor: g.created_by === yo ? "Tú" : "Tu equipo",
      fijado: pref.get(g.id)?.pinned ?? false,
      vistoEn: pref.get(g.id)?.last_viewed_at ?? null,
    })),
    ...PREDEFINIDOS.map((p) => ({
      clave: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion,
      categoria: p.categoria as string,
      creadoPor: "Konpify",
      fijado: pref.get(p.id)?.pinned ?? false,
      vistoEn: pref.get(p.id)?.last_viewed_at ?? null,
    })),
  ];

  const filtradas = todas
    .filter((f) => (cat === "fijados" ? f.fijado : cat ? f.categoria === cat : true))
    .filter((f) => !buscar || normal(`${f.nombre} ${f.descripcion}`).includes(normal(buscar)))
    .sort((a, b) => {
      if (a.fijado !== b.fijado) return a.fijado ? -1 : 1;
      if (orden === "vista") return (b.vistoEn?.getTime() ?? 0) - (a.vistoEn?.getTime() ?? 0) || a.nombre.localeCompare(b.nombre, "es");
      return a.nombre.localeCompare(b.nombre, "es");
    });

  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const pagina = Math.min(paginas, Math.max(1, Number(texto(sp.p)) || 1));
  const visibles = filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const url = (cambios: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const base = { buscar, cat, orden: orden === "vista" ? "vista" : "", p: "" , ...cambios };
    for (const [k, v] of Object.entries(base)) if (v) q.set(k, v);
    const s = q.toString();
    return `/estadisticas/informes${s ? `?${s}` : ""}`;
  };
  const nombreCategoria = (c: string) => (c === "personalizado" ? "Personalizado" : CATEGORIAS[c as Categoria]);
  const pestañas = [
    { id: "", texto: "Todos" },
    { id: "fijados", texto: "Fijados" },
    ...(guardados.length ? [{ id: "personalizado", texto: "Personalizados" }] : []),
    ...Object.entries(CATEGORIAS).map(([id, t]) => ({ id, texto: t })),
  ];

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <nav aria-label="Categorías" className="flex gap-1 overflow-x-auto border-b px-3 py-2">
        {pestañas.map((t) => (
          <Link
            key={t.id || "todos"}
            href={url({ cat: t.id || null })}
            aria-current={cat === t.id ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-md px-2.5 py-1 text-[13px] font-medium", cat === t.id ? "bg-tinta text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
          >
            {t.texto}
          </Link>
        ))}
      </nav>
      <form action="/estadisticas/informes" className="flex items-center gap-2 border-b px-3 py-2">
        {cat && <input type="hidden" name="cat" value={cat} />}
        {orden === "vista" && <input type="hidden" name="orden" value="vista" />}
        <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input name="buscar" defaultValue={buscar} placeholder="Buscar informes" aria-label="Buscar informes" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none" />
        <Button type="submit" variant="outline" size="sm">
          Buscar
        </Button>
      </form>

      {visibles.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          {cat === "fijados" ? "Aún no has fijado ningún informe. Usa la chincheta de cada fila." : "No hay informes que coincidan."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="w-10 px-2 py-2">
                  <span className="sr-only">Fijado</span>
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  <Link href={url({ orden: null })} className={cn("hover:text-foreground", orden === "nombre" && "text-foreground")}>
                    Nombre
                  </Link>
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">
                  Categoría
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">
                  <Link href={url({ orden: "vista" })} className={cn("hover:text-foreground", orden === "vista" && "text-foreground")}>
                    Última visualización
                  </Link>
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium lg:table-cell">
                  Creado por
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibles.map((f) => (
                <tr key={f.clave} className="hover:bg-muted/40">
                  <td className="px-2 py-1.5">
                    <BotonFijar clave={f.clave} nombre={f.nombre} fijado={f.fijado} />
                  </td>
                  <td className="px-2 py-2.5">
                    <Link href={`/estadisticas/informes/${f.clave}`} className="font-medium outline-none hover:underline focus-visible:underline">
                      {f.nombre}
                    </Link>
                    {f.descripcion && <span className="block text-[12px] text-muted-foreground">{f.descripcion}</span>}
                  </td>
                  <td className="hidden px-3 py-2.5 md:table-cell">
                    <Pastilla>{nombreCategoria(f.categoria)}</Pastilla>
                  </td>
                  <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{f.vistoEn ? hace(f.vistoEn) : "—"}</td>
                  <td className="hidden px-3 py-2.5 text-muted-foreground lg:table-cell">{f.creadoPor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <footer className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-[13px] text-muted-foreground">
        <span className="cifras">
          {filtradas.length === 0 ? "0 informes" : `${(pagina - 1) * POR_PAGINA + 1}–${Math.min(pagina * POR_PAGINA, filtradas.length)} de ${filtradas.length}`}
        </span>
        <span className="flex gap-1">
          <Button variant="outline" size="icon" className="size-8" asChild={pagina > 1} disabled={pagina <= 1} aria-label="Página anterior">
            {pagina > 1 ? (
              <Link href={url({ p: String(pagina - 1) })}>
                <ChevronLeftIcon aria-hidden />
              </Link>
            ) : (
              <ChevronLeftIcon aria-hidden />
            )}
          </Button>
          <Button variant="outline" size="icon" className="size-8" asChild={pagina < paginas} disabled={pagina >= paginas} aria-label="Página siguiente">
            {pagina < paginas ? (
              <Link href={url({ p: String(pagina + 1) })}>
                <ChevronRightIcon aria-hidden />
              </Link>
            ) : (
              <ChevronRightIcon aria-hidden />
            )}
          </Button>
        </span>
      </footer>
    </section>
  );
}
