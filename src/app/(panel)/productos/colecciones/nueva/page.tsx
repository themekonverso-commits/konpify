import type { Metadata } from "next";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { metacamposParaCondiciones, productosElegibles } from "@/lib/catalogo/colecciones";
import { tiendaActiva } from "@/lib/tiendas";
import { COLECCION_VACIA, EditorColeccion } from "../editor-coleccion";

export const metadata: Metadata = { title: "Crear colección" };

export default function NuevaColeccion() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </div>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const [productos, metacampos] = await Promise.all([productosElegibles(tienda.id), metacamposParaCondiciones(tienda.id)]);
  return <EditorColeccion inicial={COLECCION_VACIA} productos={productos} metacampos={metacampos} />;
}
