import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { esSlugDueno } from "@/lib/metacampos/duenos";
import { FormDefinicion } from "../../form-definicion";

export const metadata: Metadata = { title: "Agregar definición" };

export default function NuevaDefinicion({ params }: { params: Promise<{ dueno: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ dueno: string }> }) {
  const { dueno } = await params;
  if (!esSlugDueno(dueno)) notFound();
  return (
    <FormDefinicion
      inicial={{
        dueno,
        nombre: "",
        namespace: "custom",
        clave: "",
        descripcion: "",
        tipo: "single_line_text_field",
        lista: false,
        validaciones: {},
        accesoTienda: true,
        condicionColeccion: false,
        filtrable: false,
      }}
    />
  );
}
