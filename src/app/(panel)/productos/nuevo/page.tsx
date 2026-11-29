import type { Metadata } from "next";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { listarColeccionesSimples } from "@/lib/catalogo/productos";
import { definicionesDe, opcionesReferencia } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorProducto, PRODUCTO_VACIO } from "../editor-producto";

export const metadata: Metadata = { title: "Agregar producto" };

export default function NuevoProducto() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </div>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const [colecciones, definiciones, referencias] = await Promise.all([
    listarColeccionesSimples(tienda.id),
    definicionesDe(tienda.id, "PRODUCT"),
    opcionesReferencia(tienda.id),
  ]);
  return (
    <EditorProducto
      inicial={PRODUCTO_VACIO}
      colecciones={colecciones}
      moneda={tienda.currency}
      definiciones={definiciones}
      referencias={referencias}
    />
  );
}
