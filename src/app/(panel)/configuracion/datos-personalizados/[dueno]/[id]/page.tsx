import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { definicionPorId } from "@/lib/metacampos/consultas";
import { DUENOS, esSlugDueno } from "@/lib/metacampos/duenos";
import { esLista, tipoBase } from "@/lib/metacampos/tipos";
import { tiendaActiva } from "@/lib/tiendas";
import { FormDefinicion } from "../../form-definicion";

export const metadata: Metadata = { title: "Definición de metacampo" };

export default function EditarDefinicion({ params }: { params: Promise<{ dueno: string; id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ dueno: string; id: string }> }) {
  const { dueno, id } = await params;
  if (!esSlugDueno(dueno) || !z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const d = await definicionPorId(tienda.id, id);
  if (!d || d.owner_type !== DUENOS[dueno].tipo) notFound();
  return (
    <FormDefinicion
      key={id}
      valores={d.valores}
      inicial={{
        id: d.id,
        dueno,
        nombre: d.name,
        namespace: d.namespace,
        clave: d.key,
        descripcion: d.description,
        tipo: tipoBase(d.type),
        lista: esLista(d.type),
        validaciones: d.validations,
        accesoTienda: d.storefront_access,
        condicionColeccion: d.use_as_collection_condition,
        filtrable: d.admin_filterable,
      }}
    />
  );
}
