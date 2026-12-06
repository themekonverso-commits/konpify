import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { obtenerDescuento, opcionesEditor } from "@/lib/descuentos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorDescuento } from "../editor-descuento";

export const metadata: Metadata = { title: "Descuento" };

export default function FichaDescuento({ params }: { params: Promise<{ id: string }> }) {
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
  const [d, opciones] = await Promise.all([obtenerDescuento(tienda.id, id), opcionesEditor(tienda.id)]);
  if (!d) notFound();
  return (
    <EditorDescuento
      key={JSON.stringify(d.entrada)}
      inicial={d.entrada}
      opciones={opciones}
      moneda={tienda.currency}
      idioma={tienda.locale}
      maxTarifa={opciones.tarifas[0]?.max ?? null}
      estado={d.estado}
      usos={d.usos}
    />
  );
}
