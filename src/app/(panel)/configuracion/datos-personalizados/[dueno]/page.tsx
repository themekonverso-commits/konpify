import { BracesIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { definicionesDe } from "@/lib/metacampos/consultas";
import { DUENOS, esSlugDueno } from "@/lib/metacampos/duenos";
import { nombreTipo } from "@/lib/metacampos/tipos";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Metacampos" };

export default function MetacamposDe({ params }: { params: Promise<{ dueno: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-80 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ dueno: string }> }) {
  const { dueno } = await params;
  if (!esSlugDueno(dueno)) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const definiciones = await definicionesDe(tienda.id, DUENOS[dueno].tipo);

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href="/configuracion/datos-personalizados" className="text-sm text-muted-foreground hover:text-foreground">
            Metacampos
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold tracking-tight">{DUENOS[dueno].nombre}</h1>
        </div>
        <Button asChild>
          <Link href={`/configuracion/datos-personalizados/${dueno}/nueva`}>Agregar definición</Link>
        </Button>
      </header>

      {definiciones.length === 0 ? (
        <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
          <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
            <BracesIcon className="size-5" aria-hidden />
          </span>
          <h2 className="mt-3 text-base font-semibold">Sin metacampos de {DUENOS[dueno].nombre.toLowerCase()}</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Añade campos propios (material, guía de tallas, fecha de lanzamiento…) que aparecerán en el editor y en la API.
          </p>
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Nombre</th>
                <th className="px-2 py-2 font-medium">Identificador</th>
                <th className="px-2 py-2 font-medium">Tipo</th>
                <th className="px-2 py-2 pr-5 font-medium">Valores</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {definiciones.map((d) => (
                <tr key={d.id} className="hover:bg-muted/40">
                  <td className="px-5 py-2.5">
                    <Link href={`/configuracion/datos-personalizados/${dueno}/${d.id}`} className="font-medium hover:underline">
                      {d.name}
                    </Link>
                    <span className="ml-2 inline-flex gap-1">
                      {d.use_as_collection_condition && <Pastilla>Colecciones</Pastilla>}
                      {!d.storefront_access && <Pastilla>Solo panel</Pastilla>}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 font-mono text-[13px] text-muted-foreground">
                    {d.namespace}.{d.key}
                  </td>
                  <td className="px-2 py-2.5 text-muted-foreground">{nombreTipo(d.type)}</td>
                  <td className="cifras px-2 py-2.5 pr-5 text-muted-foreground">{d.valores}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
