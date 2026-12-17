-- Ganancias del repartidor: lo que cobra por cada entrega.
--
-- Cada tienda fija un pago por entrega (Configuración › Repartidores). Al entregar un pedido, el importe se
-- copia en la entrega: si el pago cambia más adelante, lo ya ganado no cambia. Solo cuenta la entrega hecha
-- («entregada»); un «No entregado» no se paga. No tiene nada que ver con lo que paga el cliente por el envío.
--
-- Solo altas: dos columnas, tres funciones y un trigger nuevos.

alter table public.store_delivery_settings
  add column courier_fee_cents integer not null default 0 check (courier_fee_cents between 0 and 100000);

alter table public.deliveries
  add column courier_fee_cents integer check (courier_fee_cents is null or courier_fee_cents between 0 and 100000);

-- Al pasar a «entregada», la entrega se queda con el pago vigente de su tienda.
create or replace function privado.reparto_fijar_pago()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'entregada' and old.status is distinct from 'entregada' and new.courier_fee_cents is null then
    new.courier_fee_cents := coalesce(
      (select s.courier_fee_cents from public.store_delivery_settings s where s.store_id = new.store_id), 0);
  end if;
  return new;
end $$;

create trigger deliveries_reparto_pago before update of status on public.deliveries
  for each row execute function privado.reparto_fijar_pago();

-- Panel: el dueño fija el pago por entrega.
create or replace function public.guardar_pago_repartidor(p_tienda uuid, p_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda cambia el pago a los repartidores.' using errcode = '42501';
  end if;
  if p_cents is null or p_cents < 0 or p_cents > 100000 then
    raise exception 'El pago por entrega tiene que estar entre 0 y 1.000 €.' using errcode = 'P0001';
  end if;
  insert into public.store_delivery_settings (store_id, courier_fee_cents) values (p_tienda, p_cents)
  on conflict (store_id) do update set courier_fee_cents = excluded.courier_fee_cents;
end $$;

-- API de la app: las entregas hechas por el repartidor desde una fecha, con lo que ganó en cada una.
-- Sin datos del cliente: solo el número de pedido, la zona (código postal y ciudad) y la hora.
create or replace function privado.reparto_ganancias(p_tienda uuid, p_repartidor uuid, p_desde timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'fee_cents', coalesce((select s.courier_fee_cents from public.store_delivery_settings s where s.store_id = p_tienda), 0),
    'currency', (select st.currency from public.stores st where st.id = p_tienda),
    'deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'order', o.name,
        'area', jsonb_build_object('zip', o.shipping_address ->> 'zip', 'city', o.shipping_address ->> 'city'),
        'delivered_at', d.delivered_at,
        'fee_cents', coalesce(d.courier_fee_cents, 0)
      ) order by d.delivered_at desc)
      from public.deliveries d join public.orders o on o.id = d.order_id
      where d.store_id = p_tienda and d.courier_id = p_repartidor and d.status = 'entregada' and d.delivered_at >= p_desde
    ), '[]'::jsonb)
  )
$$;

revoke all on function privado.reparto_fijar_pago(), privado.reparto_ganancias(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.guardar_pago_repartidor(uuid, integer) from public, anon;
grant execute on function public.guardar_pago_repartidor(uuid, integer) to authenticated;
