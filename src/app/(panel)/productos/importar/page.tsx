import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { tiendaActiva } from "@/lib/tiendas";
import { FormImportar } from "./form-importar";

export const metadata: Metadata = { title: "Importar productos" };

export default function ImportarProductos() {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <div className="mb-5 flex min-w-0 items-center gap-2">
        <Link href="/productos" className="text-sm text-muted-foreground hover:text-foreground">
          Productos
        </Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold tracking-tight">Importar productos</h1>
      </div>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </div>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  return <FormImportar />;
}
