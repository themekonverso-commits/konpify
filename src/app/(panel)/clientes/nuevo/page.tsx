import type { Metadata } from "next";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { definicionesDe, opcionesReferencia } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { CLIENTE_VACIO, EditorCliente } from "../editor-cliente";

export const metadata: Metadata = { title: "Nuevo cliente" };

export default function NuevoCliente() {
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
  const [definiciones, referencias] = await Promise.all([definicionesDe(tienda.id, "CUSTOMER"), opcionesReferencia(tienda.id)]);
  return <EditorCliente inicial={CLIENTE_VACIO} definiciones={definiciones} referencias={referencias} />;
}
