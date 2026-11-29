import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { metacamposParaCondiciones, obtenerColeccionParaEditar, productosElegibles } from "@/lib/catalogo/colecciones";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorColeccion } from "../editor-coleccion";

export const metadata: Metadata = { title: "Colección" };

export default function EditarColeccion({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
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
  const [coleccion, productos, metacampos] = await Promise.all([
    obtenerColeccionParaEditar(tienda.id, id),
    productosElegibles(tienda.id),
    metacamposParaCondiciones(tienda.id),
  ]);
  if (!coleccion) notFound();
  return <EditorColeccion key={id} inicial={coleccion.entrada} productos={productos} porRegla={coleccion.porRegla} metacampos={metacampos} />;
}
