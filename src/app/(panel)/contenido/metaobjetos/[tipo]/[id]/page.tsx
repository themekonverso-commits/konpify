import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { definicionMetaobjeto, opcionesReferencia } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { FormEntrada } from "../form-entrada";

export const metadata: Metadata = { title: "Entrada" };

export default function EditarEntrada({ params }: { params: Promise<{ tipo: string; id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ tipo: string; id: string }> }) {
  const { tipo, id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const [def, referencias] = await Promise.all([
    definicionMetaobjeto(tienda.id, { tipo: decodeURIComponent(tipo) }),
    opcionesReferencia(tienda.id),
  ]);
  if (!def) notFound();
  const [entrada] = await comoUsuario(
    (tx) => tx<{ id: string; handle: string; status: "active" | "draft"; values: Record<string, string> }[]>`
      select id, handle, status, "values" from public.metaobjects where id = ${id} and definition_id = ${def.id}`,
  );
  if (!entrada) notFound();
  return (
    <FormEntrada
      key={id}
      definicion={{ nombre: def.name, tipo: def.type, publicable: def.publishable }}
      campos={def.campos}
      referencias={referencias}
      inicial={{ id: entrada.id, definicionId: def.id, handle: entrada.handle, estado: entrada.status, valores: entrada.values }}
    />
  );
}
