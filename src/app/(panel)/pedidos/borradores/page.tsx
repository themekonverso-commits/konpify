import { FileTextIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Borradores" };

export default function Borradores() {
  return (
    <Pagina
      titulo="Borradores"
      descripcion="Pedidos preparados a medias: presupuestos, ventas por teléfono o encargos. No reservan existencias."
      acciones={
        <Button asChild>
          <Link href="/pedidos/nuevo">Crear pedido</Link>
        </Button>
      }
    >
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista />
      </Suspense>
    </Pagina>
  );
}

type Fila = {
  id: string;
  name: string;
  status: string;
  updated_at: Date;
  cliente: string | null;
  subtotal: string;
  articulos: number;
  completed_order_id: string | null;
  pedido: string | null;
};

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });

async function Lista() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  // El subtotal es orientativo (precios actuales del catálogo); el total definitivo se calcula al crear el pedido.
  const filas = await comoUsuario(
    (tx) => tx<Fila[]>`
      select d.id, d.name, d.status, d.updated_at, d.completed_order_id, o.name as pedido,
        coalesce(nullif(btrim(c.first_name || ' ' || c.last_name), ''), c.email, d.email) as cliente,
        (select coalesce(sum(v.price_cents * (l ->> 'quantity')::int), 0) from jsonb_array_elements(d.lines) l
          join public.product_variants v on v.id = (l ->> 'variant_id')::uuid) as subtotal,
        (select coalesce(sum((l ->> 'quantity')::int), 0)::int from jsonb_array_elements(d.lines) l) as articulos
      from public.draft_orders d
        left join public.customers c on c.id = d.customer_id
        left join public.orders o on o.id = d.completed_order_id
      where d.store_id = ${tienda.id}
      order by d.status, d.updated_at desc limit 250`,
  );

  if (filas.length === 0) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <FileTextIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">No hay borradores</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">En «Crear pedido», pulsa «Guardar como borrador» para dejarlo a medias y terminarlo después.</p>
      </section>
    );
  }

  return (
    <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2.5 font-medium">Borrador</th>
            <th className="px-2 py-2.5 font-medium">Actualizado</th>
            <th className="px-2 py-2.5 font-medium">Cliente</th>
            <th className="px-2 py-2.5 font-medium">Estado</th>
            <th className="px-2 py-2.5 pr-4 text-right font-medium">Subtotal</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map((d) => (
            <tr key={d.id} className="hover:bg-muted/40">
              <td className="px-4 py-2.5">
                {d.status === "open" ? (
                  <Link href={`/pedidos/borradores/${d.id}`} className="font-medium hover:underline">
                    {d.name}
                  </Link>
                ) : (
                  <span className="font-medium text-muted-foreground">{d.name}</span>
                )}
              </td>
              <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground">{fecha.format(d.updated_at)}</td>
              <td className="px-2 py-2.5">{d.cliente ?? "Sin cliente"}</td>
              <td className="px-2 py-2.5">
                {d.status === "open" ? (
                  <Pastilla tono="atencion">Abierto</Pastilla>
                ) : d.completed_order_id ? (
                  <Link href={`/pedidos/${d.completed_order_id}`} className="hover:underline">
                    <Pastilla tono="hecho">Pedido {d.pedido}</Pastilla>
                  </Link>
                ) : (
                  <Pastilla>Completado</Pastilla>
                )}
              </td>
              <td className="cifras px-2 py-2.5 pr-4 text-right">
                {formatoDinero(Number(d.subtotal), tienda.currency, tienda.locale)}
                <span className="block text-[12px] text-muted-foreground">
                  {d.articulos} {d.articulos === 1 ? "artículo" : "artículos"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
