import { PackageIcon, ReceiptIcon, ShoppingBagIcon, TruckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { opcionesEditor } from "@/lib/descuentos/consultas";
import { descuentoVacio, esTipo, TIPOS, type Tipo } from "@/lib/descuentos/esquemas";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorDescuento } from "../editor-descuento";

export const metadata: Metadata = { title: "Crear descuento" };

type Params = Promise<Record<string, string | string[] | undefined>>;

const DESCRIPCION: Record<Tipo, { texto: string; icono: typeof PackageIcon }> = {
  amount_products: { texto: "Rebaja productos o colecciones concretas.", icono: PackageIcon },
  bxgy: { texto: "Regala o rebaja artículos cuando el cliente compra otros.", icono: ShoppingBagIcon },
  amount_order: { texto: "Rebaja el importe total del pedido.", icono: ReceiptIcon },
  free_shipping: { texto: "Quita el coste de envío del pedido.", icono: TruckIcon },
};

export default function NuevoDescuento({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<div className="mx-auto h-[500px] w-full max-w-[1100px] animate-pulse rounded-xl bg-card shadow-xs" />}>
      <Contenido searchParams={searchParams} />
    </Suspense>
  );
}

async function Contenido({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const { tipo } = await searchParams;

  if (!esTipo(tipo)) {
    return (
      <Pagina titulo="Elige el tipo de descuento">
        <ul className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(TIPOS) as Tipo[]).map((t) => {
            const Icono = DESCRIPCION[t].icono;
            return (
              <li key={t}>
                <Link
                  href={`/descuentos/nuevo?tipo=${t}`}
                  className="flex h-full items-start gap-3 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-foreground/30 hover:bg-muted/40"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Icono className="size-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{TIPOS[t].nombre}</span>
                    <span className="block text-[13px] text-muted-foreground">{DESCRIPCION[t].texto}</span>
                    <span className="mt-1 block text-[12px] text-muted-foreground">{TIPOS[t].clase}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Pagina>
    );
  }

  const opciones = await opcionesEditor(tienda.id);
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <EditorDescuento
        inicial={descuentoVacio(tipo)}
        opciones={opciones}
        moneda={tienda.currency}
        idioma={tienda.locale}
        maxTarifa={opciones.tarifas[0]?.max ?? null}
      />
    </div>
  );
}
