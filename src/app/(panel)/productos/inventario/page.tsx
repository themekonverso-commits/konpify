import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { TablaInventario, type FilaInventario } from "./tabla-inventario";

export const metadata: Metadata = { title: "Inventario" };

export default function Inventario() {
  return (
    <Pagina titulo="Inventario" descripcion="Existencias en la ubicación «Principal», agrupadas por producto. Cada cambio queda registrado.">
      <Suspense fallback={<div className="h-60 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const filas = await comoUsuario(
    (tx) => tx<FilaInventario[]>`
      select v.id, p.id as producto_id, p.title as producto, v.title as variante, v.sku,
        coalesce((select m.url from public.media m where m.id = v.media_id),
          (select m.url from public.product_media pm join public.media m on m.id = pm.media_id
            where pm.product_id = p.id order by pm.position limit 1)) as imagen,
        coalesce((select sum(l.available) from public.inventory_levels l where l.variant_id = v.id), 0)::int as disponible,
        v.inventory_policy = 'continue' as vende_sin_existencias
      from public.product_variants v join public.products p on p.id = v.product_id
      where p.store_id = ${tienda.id} and p.tracks_inventory and p.status <> 'archived'
      order by p.title, v.position
      limit 1000`,
  );
  return <TablaInventario filas={filas} />;
}
