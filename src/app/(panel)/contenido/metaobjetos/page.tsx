import { ChevronRightIcon, LayersIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { resumenDatosPersonalizados } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Metaobjetos" };

export default function Metaobjetos() {
  return (
    <Pagina titulo="Metaobjetos" descripcion="Contenidos con estructura propia que tu tienda recibe por la API.">
      <Suspense fallback={<div className="h-60 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista />
      </Suspense>
    </Pagina>
  );
}

async function Lista() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const { metaobjetos } = await resumenDatosPersonalizados(tienda.id);

  if (metaobjetos.length === 0) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <LayersIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Primero define un metaobjeto</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">Por ejemplo, «Preguntas frecuentes» con los campos pregunta y respuesta.</p>
        <Button asChild className="mt-5">
          <Link href="/configuracion/datos-personalizados/metaobjetos/nueva">Agregar definición</Link>
        </Button>
      </section>
    );
  }

  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
      {metaobjetos.map((m) => (
        <li key={m.id}>
          <Link href={`/contenido/metaobjetos/${m.type}`} className="flex items-center gap-3 px-5 py-3.5 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{m.name}</span>
              <span className="block font-mono text-xs text-muted-foreground">{m.type}</span>
            </span>
            <span className="cifras text-sm text-muted-foreground">
              {m.entradas} {m.entradas === 1 ? "entrada" : "entradas"}
            </span>
            <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
