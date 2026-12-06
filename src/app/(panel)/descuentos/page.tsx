import { TicketPercentIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { listarDescuentos } from "@/lib/descuentos/consultas";
import { ESTADOS, resumenDescuento, TIPOS, type EstadoDescuento } from "@/lib/descuentos/esquemas";
import { tiendaActiva } from "@/lib/tiendas";
import { cn } from "@/lib/utils";
import { TablaDescuentos } from "./tabla-descuentos";

export const metadata: Metadata = { title: "Descuentos" };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default function Descuentos({ searchParams }: { searchParams: Params }) {
  return (
    <Pagina
      titulo="Descuentos"
      acciones={
        <Button asChild>
          <Link href="/descuentos/nuevo">Crear descuento</Link>
        </Button>
      }
    >
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

const PESTANAS: { valor: EstadoDescuento | null; nombre: string }[] = [
  { valor: null, nombre: "Todos" },
  { valor: "active", nombre: "Activos" },
  { valor: "scheduled", nombre: "Programados" },
  { valor: "expired", nombre: "Caducados" },
];

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" });

async function Lista({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const estado = typeof sp.estado === "string" && sp.estado in ESTADOS ? (sp.estado as EstadoDescuento) : null;
  const metodo = sp.metodo === "code" || sp.metodo === "automatic" ? sp.metodo : null;
  const filas = await listarDescuentos(tienda.id, { q, estado, metodo });
  const dinero = (c: number) => formatoDinero(c, tienda.currency, tienda.locale);
  const enlace = (cambios: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const valores = { q: q || null, estado, metodo, ...cambios };
    for (const [k, v] of Object.entries(valores)) if (v) u.set(k, v);
    const s = u.toString();
    return s ? `/descuentos?${s}` : "/descuentos";
  };

  if (filas.length === 0 && !q && !estado && !metodo) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <TicketPercentIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Gestiona descuentos y promociones</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Crea códigos que el cliente escribe al pagar o descuentos automáticos que se aplican solos: en productos, en todo el pedido, compra X y llévate Y o envío gratis.
        </p>
        <Button asChild className="mt-5">
          <Link href="/descuentos/nuevo">Crear descuento</Link>
        </Button>
      </section>
    );
  }

  return (
    <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
        {PESTANAS.map((p) => (
          <Link
            key={p.nombre}
            href={enlace({ estado: p.valor })}
            aria-current={estado === p.valor ? "page" : undefined}
            className={cn(
              "rounded-lg px-2.5 py-1 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
              estado === p.valor && "bg-muted text-foreground",
            )}
          >
            {p.nombre}
          </Link>
        ))}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden />
        {(
          [
            [null, "Cualquier método"],
            ["code", "Código"],
            ["automatic", "Automático"],
          ] as const
        ).map(([valor, nombre]) => (
          <Link
            key={nombre}
            href={enlace({ metodo: valor })}
            aria-current={metodo === valor ? "page" : undefined}
            className={cn(
              "rounded-lg px-2.5 py-1 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground",
              metodo === valor && "bg-muted font-medium text-foreground",
            )}
          >
            {nombre}
          </Link>
        ))}
        <form role="search" action="/descuentos" className="ml-auto flex min-w-[220px] flex-1 justify-end">
          {estado && <input type="hidden" name="estado" value={estado} />}
          {metodo && <input type="hidden" name="metodo" value={metodo} />}
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar descuentos"
            placeholder="Buscar por título o código"
            className="h-8 w-full max-w-[280px] rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring md:text-sm"
          />
        </form>
      </div>
      {filas.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-medium">No hay descuentos que coincidan</p>
          <Link href="/descuentos" className="mt-1 inline-block text-[13px] font-medium text-rojo-texto hover:underline">
            Quitar filtros
          </Link>
        </div>
      ) : (
        <TablaDescuentos
          key={filas.map((f) => f.id).join()}
          filas={filas.map((d) => ({
            id: d.id,
            titulo: d.method === "code" ? (d.codigo ?? d.title) : d.title,
            masCodigos: Math.max(0, d.n_codigos - 1),
            subtitulo: d.method === "code" && d.title && d.title !== d.codigo ? d.title : null,
            resumen: resumenDescuento(d, dinero)[0],
            estado: d.estado,
            metodo: d.method === "code" ? "Código" : "Automático",
            tipo: TIPOS[d.kind].corto,
            clase: TIPOS[d.kind].clase,
            usos: d.usage_limit ? `${d.usage_count} / ${d.usage_limit}` : String(d.usage_count),
            combina: [d.combines_product && "Producto", d.combines_order && "Pedido", d.combines_shipping && "Envío"].filter(Boolean) as string[],
            fechas: `${fecha.format(d.starts_at)}${d.ends_at ? ` – ${fecha.format(d.ends_at)}` : ""}`,
          }))}
        />
      )}
    </section>
  );
}
