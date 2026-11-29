import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { definicionMetaobjeto } from "@/lib/metacampos/consultas";
import { esLista, tipoBase } from "@/lib/metacampos/tipos";
import { tiendaActiva } from "@/lib/tiendas";
import { FormMetaobjeto } from "../form-metaobjeto";

export const metadata: Metadata = { title: "Metaobjeto" };

export default function EditarMetaobjeto({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const d = await definicionMetaobjeto(tienda.id, { id });
  if (!d) notFound();
  return (
    <FormMetaobjeto
      key={id}
      entradas={d.entradas}
      inicial={{
        id: d.id,
        nombre: d.name,
        tipo: d.type,
        descripcion: d.description,
        campoNombre: d.display_name_key ?? "",
        accesoTienda: d.storefront_access,
        publicable: d.publishable,
        campos: d.campos.map((c) => ({
          clave: c.key,
          nombre: c.name,
          descripcion: c.description,
          tipo: tipoBase(c.type),
          lista: esLista(c.type),
          obligatorio: c.required,
          validaciones: c.validations,
          existente: true,
        })),
      }}
    />
  );
}
