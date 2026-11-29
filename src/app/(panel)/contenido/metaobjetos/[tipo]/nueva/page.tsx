import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { definicionMetaobjeto, opcionesReferencia } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { FormEntrada } from "../form-entrada";

export const metadata: Metadata = { title: "Agregar entrada" };

export default function NuevaEntrada({ params }: { params: Promise<{ tipo: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const [def, referencias] = await Promise.all([
    definicionMetaobjeto(tienda.id, { tipo: decodeURIComponent(tipo) }),
    opcionesReferencia(tienda.id),
  ]);
  if (!def) notFound();
  return (
    <FormEntrada
      definicion={{ nombre: def.name, tipo: def.type, publicable: def.publishable }}
      campos={def.campos}
      referencias={referencias}
      inicial={{ definicionId: def.id, handle: "", estado: "active", valores: {} }}
    />
  );
}
