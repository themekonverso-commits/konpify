import { FolderIcon, ImageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { listarColecciones } from "@/lib/catalogo/colecciones";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Colecciones" };

export default function Colecciones() {
  return (
    <Pagina
      titulo="Colecciones"
      acciones={
        <Button asChild>
          <Link href="/productos/colecciones/nueva">Crear colección</Link>
        </Button>
      }
    >
      <Suspense fallback={<div className="h-60 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista />
      </Suspense>
    </Pagina>
  );
}

async function Lista() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const colecciones = await listarColecciones(tienda.id);

  if (colecciones.length === 0) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <FolderIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Agrupa tus productos en colecciones</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">A mano o con condiciones (etiqueta, precio, proveedor…) que se actualizan solas.</p>
        <Button asChild className="mt-5">
          <Link href="/productos/colecciones/nueva">Crear colección</Link>
        </Button>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <table className="w-full text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2.5 font-medium">Título</th>
            <th className="px-2 py-2.5 font-medium">Productos</th>
            <th className="px-2 py-2.5 pr-4 font-medium">Condiciones</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {colecciones.map((c) => (
            <tr key={c.id} className="hover:bg-muted/40">
              <td className="px-4 py-2.5">
                <Link href={`/productos/colecciones/${c.id}`} className="flex items-center gap-2.5 font-medium hover:underline">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                    {c.imagen ? (
                      // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
                      <img src={c.imagen} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-4" aria-hidden />
                    )}
                  </span>
                  {c.title}
                </Link>
              </td>
              <td className="cifras px-2 py-2.5 text-muted-foreground">{c.productos}</td>
              <td className="px-2 py-2.5 pr-4">
                {c.kind === "smart" ? (
                  <Pastilla tono="neutro">Automática · {c.condiciones}</Pastilla>
                ) : (
                  <span className="text-muted-foreground">Manual</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
