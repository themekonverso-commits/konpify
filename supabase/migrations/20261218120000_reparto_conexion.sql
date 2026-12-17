-- Repartidor conectado o desconectado.
--
-- En la app, el repartidor pulsa «Conectarme» para empezar a llevar pedidos y «Desconectarme» al acabar.
-- Solo a los conectados se les puede asignar un pedido (panel, asignación masiva y MCP). Desconectarse no
-- quita los pedidos que ya lleva: los termina igual.
--
-- Solo altas: dos columnas y una función nuevas; reparto_yo y reparto_asignar se reescriben iguales,
-- con el dato nuevo y la comprobación de conexión.

alter table public.couriers
  add column online boolean not null default false,
  add column online_changed_at timestamptz;

-- App: conectarse o desconectarse.
create or replace function privado.reparto_conectar(p_tienda uuid, p_repartidor uuid, p_online boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r boolean;
begin
  update public.couriers set online = p_online, online_changed_at = now()
  where id = p_repartidor and store_id = p_tienda and active
  returning online into r;
  if r is null then raise exception 'Repartidor no encontrado.' using errcode = 'P0002'; end if;
  return r;
end $$;

revoke all on function privado.reparto_conectar(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function privado.reparto_yo(p_tienda uuid, p_repartidor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'courier', jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'vehicle', c.vehicle, 'online', c.online),
    'store', jsonb_build_object('name', s.name, 'currency', s.currency, 'timezone', s.timezone,
      'ready_on', coalesce(a.ready_on, 'aceptar'),
      'start', case when a.start_lat is not null and a.start_lng is not null
        then jsonb_build_object('label', a.start_label, 'lat', a.start_lat, 'lng', a.start_lng) end)
  )
  from public.couriers c
  join public.stores s on s.id = c.store_id
  left join public.store_delivery_settings a on a.store_id = c.store_id
  where c.id = p_repartidor and c.store_id = p_tienda
$$;

create or replace function privado.reparto_asignar(p_pedido uuid, p_repartidor uuid, p_actor uuid, p_autor text default 'staff')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype;
  c public.couriers%rowtype;
  d public.deliveries%rowtype;
begin
  select * into o from public.orders where id = p_pedido for update;
  if o.id is null then raise exception 'Pedido no encontrado.' using errcode = 'P0002'; end if;
  select * into c from public.couriers where id = p_repartidor and store_id = o.store_id;
  if c.id is null then raise exception 'Repartidor no encontrado.' using errcode = 'P0002'; end if;
  if not c.active then raise exception 'Ese repartidor está desactivado.' using errcode = 'P0001'; end if;
  if not c.online then raise exception 'Ese repartidor está desconectado: tiene que conectarse en la app.' using errcode = 'P0001'; end if;
  if o.cancelled_at is not null then raise exception 'El pedido está cancelado.' using errcode = 'P0001'; end if;
  if o.delivery_status = 'delivered' then raise exception 'El pedido ya está entregado.' using errcode = 'P0001'; end if;
  if not privado.pedido_es_domicilio(o.id) then
    raise exception 'Solo se asignan repartidores a los pedidos a domicilio.' using errcode = 'P0001';
  end if;

  select * into d from public.deliveries
  where order_id = o.id and status in ('asignada', 'aceptada', 'en_camino', 'en_destino');
  if d.id is not null and d.courier_id = p_repartidor then return d.id; end if;
  if d.id is not null then perform privado.reparto_cancelar_viva(o.id, p_autor); end if;

  insert into public.deliveries (store_id, order_id, courier_id, assigned_by)
  values (o.store_id, o.id, p_repartidor, p_actor) returning * into d;
  perform privado.suceso_reparto(d, 'delivery.assigned', 'Repartidor asignado: ' || c.name || '.', p_autor);
  perform privado.aviso_reparto('assigned', d);
  return d.id;
end $$;
