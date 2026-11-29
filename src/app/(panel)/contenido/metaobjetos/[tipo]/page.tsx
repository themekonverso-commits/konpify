import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { definicionMetaobjeto } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Entradas" };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" });

export default function Entradas({ params }: { params: Promise<{ tipo: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const def = await definicionMetaobjeto(tienda.id, { tipo: decodeURIComponent(tipo) });
  if (!def) notFound();
  const entradas = await comoUsuario(
    (tx) => tx<{ id: string; handle: string; display_name: string; status: string; updated_at: Date }[]>`
      select id, handle, display_name, status, updated_at from public.metaobjects
      where definition_id = ${def.id} order by updated_at desc limit 500`,
  );

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/contenido/metaobjetos" className="text-sm text-muted-foreground hover:text-foreground">
            Metaobjetos
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{def.name}</h1>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href={`/configuracion/datos-personalizados/metaobjetos/${def.id}`}>Gestionar definición</Link>
          </Button>
          <Button asChild>
            <Link href={`/contenido/metaobjetos/${def.type}/nueva`}>Agregar entrada</Link>
          </Button>
        </div>
      </header>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {entradas.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">Aún no hay entradas.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Nombre</th>
                <th className="hidden px-2 py-2 font-medium sm:table-cell">Identificador</th>
                {def.publishable && <th className="px-2 py-2 font-medium">Estado</th>}
                <th className="px-2 py-2 pr-5 font-medium">Actualizada</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {entradas.map((e) => (
                <tr key={e.id} className="hover:bg-muted/40">
                  <td className="px-5 py-2.5">
                    <Link href={`/contenido/metaobjetos/${def.type}/${e.id}`} className="font-medium hover:underline">
                      {e.display_name || e.handle}
                    </Link>
                  </td>
                  <td className="hidden px-2 py-2.5 font-mono text-[13px] text-muted-foreground sm:table-cell">{e.handle}</td>
                  {def.publishable && (
                    <td className="px-2 py-2.5">
                      <Pastilla tono={e.status === "active" ? "hecho" : "neutro"}>{e.status === "active" ? "Activa" : "Borrador"}</Pastilla>
                    </td>
                  )}
                  <td className="px-2 py-2.5 pr-5 text-muted-foreground">{fecha.format(e.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
