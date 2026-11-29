import { PackageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { listarProductos } from "@/lib/catalogo/productos";
import { tiendaActiva } from "@/lib/tiendas";
import { BuscadorProductos, TablaProductos } from "./lista-productos";

export const metadata: Metadata = { title: "Productos" };

export default function Productos({ searchParams }: PageProps<"/productos">) {
  return (
    <Pagina
      titulo="Productos"
      acciones={
        <>
          <Button variant="outline" asChild>
            <a href="/api/panel/exportar/productos" download>
              Exportar
            </a>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/productos/importar">Importar</Link>
          </Button>
          <Button asChild>
            <Link href="/productos/nuevo">Agregar producto</Link>
          </Button>
        </>
      }
    >
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const estado = typeof sp.estado === "string" ? sp.estado : "";
  const productos = await listarProductos(tienda.id, { q, estado });

  const sinFiltros = !q && !estado;
  if (productos.length === 0 && sinFiltros) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <PackageIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Añade tu primer producto</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">Cuando lo actives, tu tienda lo recibirá por la API.</p>
        <Button asChild className="mt-5">
          <Link href="/productos/nuevo">Agregar producto</Link>
        </Button>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <BuscadorProductos q={q} estado={estado} />
      <TablaProductos productos={productos} hayFiltros={!sinFiltros} />
    </section>
  );
}
