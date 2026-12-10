import "server-only";

import type { ClienteOpcion, TarifaOpcion, VarianteOpcion } from "@/app/(panel)/pedidos/nuevo/form-pedido";
import { comoUsuario } from "@/lib/db/sesion";

/** Productos, clientes y tarifas para el formulario de pedido y de borrador. */
export async function opcionesPedido(tienda: { id: string }) {
  return comoUsuario(async (tx) => ({
    variantes: await tx<VarianteOpcion[]>`
      select v.id, p.title as producto, nullif(v.title, 'Default Title') as variante, v.sku, v.price_cents::int as precio,
        p.status, p.tracks_inventory as controla, v.inventory_policy as politica,
        coalesce((select sum(l.available) from public.inventory_levels l where l.variant_id = v.id), 0)::int as disponible,
        coalesce((select m.url from public.media m where m.id = v.media_id),
          (select m.url from public.product_media pm join public.media m on m.id = pm.media_id where pm.product_id = p.id order by pm.position limit 1)) as imagen
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.store_id = ${tienda.id} and p.status <> 'archived'
      order by p.title, v.position limit 500`,
    clientes: await tx<ClienteOpcion[]>`
      select c.id, nullif(btrim(c.first_name || ' ' || c.last_name), '') as nombre, c.email,
        case when a.id is null then null else jsonb_build_object(
          'nombre', a.first_name, 'apellido', a.last_name, 'empresa', a.company, 'direccion1', a.address1, 'direccion2', a.address2,
          'ciudad', a.city, 'provincia', a.province, 'codigoPostal', a.zip, 'pais', a.country_code) end as direccion
      from public.customers c left join public.customer_addresses a on a.id = c.default_address_id
      where c.store_id = ${tienda.id} order by c.updated_at desc limit 250`,
    tarifas: await tx<TarifaOpcion[]>`
      select id, name as nombre, price_cents::int as precio, country_codes as paises
      from public.shipping_rates where store_id = ${tienda.id} and active order by position, price_cents`,
  }));
}
