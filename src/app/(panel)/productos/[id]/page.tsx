import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { listarColeccionesSimples, obtenerProductoParaEditar } from "@/lib/catalogo/productos";
import { definicionesDe, opcionesReferencia } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorProducto } from "../editor-producto";

export const metadata: Metadata = { title: "Producto" };

export default function EditarProducto({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-xl bg-card shadow-xs" />}>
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
  const [producto, colecciones, definiciones, referencias] = await Promise.all([
    obtenerProductoParaEditar(tienda.id, id),
    listarColeccionesSimples(tienda.id),
    definicionesDe(tienda.id, "PRODUCT"),
    opcionesReferencia(tienda.id),
  ]);
  if (!producto) notFound();
  return (
    <EditorProducto
      key={id}
      inicial={producto.entrada}
      colecciones={colecciones}
      coleccionesPorRegla={producto.coleccionesPorRegla}
      moneda={tienda.currency}
      definiciones={definiciones}
      referencias={referencias}
    />
  );
}
