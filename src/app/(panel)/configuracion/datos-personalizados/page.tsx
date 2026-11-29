import { ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { resumenDatosPersonalizados } from "@/lib/metacampos/consultas";
import { DUENOS, type SlugDueno } from "@/lib/metacampos/duenos";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Metacampos y metaobjetos" };

export default function DatosPersonalizados() {
  return (
    <Pagina titulo="Metacampos y metaobjetos" descripcion="Campos propios para tus recursos y contenidos estructurados que tu tienda recibe por la API.">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const { conteos, metaobjetos } = await resumenDatosPersonalizados(tienda.id);

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <h2 className="border-b px-5 py-3.5 text-sm font-semibold">Definiciones de metacampos</h2>
        <ul className="divide-y">
          {(Object.keys(DUENOS) as SlugDueno[]).map((slug) => (
            <li key={slug}>
              <Link
                href={`/configuracion/datos-personalizados/${slug}`}
                className="flex items-center gap-3 px-5 py-3 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
              >
                <span className="flex-1 font-medium">{DUENOS[slug].nombre}</span>
                <span className="cifras text-muted-foreground">{conteos[DUENOS[slug].tipo] ?? 0}</span>
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
          <h2 className="text-sm font-semibold">Definiciones de metaobjetos</h2>
          <Button asChild size="sm">
            <Link href="/configuracion/datos-personalizados/metaobjetos/nueva">Agregar definición</Link>
          </Button>
        </header>
        {metaobjetos.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">
            Aún no hay metaobjetos. Sirven para contenidos con estructura propia: preguntas frecuentes, guía de tallas, reseñas de prensa…
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Nombre</th>
                <th className="px-2 py-2 font-medium">Tipo</th>
                <th className="px-2 py-2 pr-5 font-medium">Entradas</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {metaobjetos.map((m) => (
                <tr key={m.id} className="hover:bg-muted/40">
                  <td className="px-5 py-2.5">
                    <Link href={`/configuracion/datos-personalizados/metaobjetos/${m.id}`} className="font-medium hover:underline">
                      {m.name}
                    </Link>
                    {!m.storefront_access && <Pastilla className="ml-2">Sin acceso desde la tienda</Pastilla>}
                  </td>
                  <td className="px-2 py-2.5 font-mono text-[13px] text-muted-foreground">{m.type}</td>
                  <td className="px-2 py-2.5 pr-5">
                    <Link href={`/contenido/metaobjetos/${m.type}`} className="cifras text-rojo-texto hover:underline">
                      {m.entradas}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
