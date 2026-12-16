-- Reparto (2026-12-16, app de repartidores de banana's). Solo altas: no cambia nada de lo que ya existe.
--
-- Un repartidor (couriers) recibe entregas (deliveries), una por pedido a domicilio, y las lleva en una
-- ruta (delivery_routes). El estado de la entrega manda sobre el paso de «Entrega» del pedido, que es lo
-- que ve el cliente en la página de seguimiento:
--
--   asignada → aceptada (pedido «Listo») → en_camino (pedido «En camino») → en_destino → entregada (pedido «Entregado»)
--            ↘ rechazada (vuelve a quedar sin repartidor)                              ↘ fallida (el pedido sigue «En camino» + suceso crítico)
--   cancelada: el panel quitó o cambió el repartidor.
--
-- Las funciones public.* son del panel (comprueban que quien llama es miembro de la tienda). Las privado.*
-- las llama la API de reparto (/api/v1/reparto) con el repartidor ya identificado por su sesión de Clerk;
-- cada una comprueba que la entrega es de ese repartidor. Errores propios, para que la API responda bien:
--   RP409 transición no válida · RP403 la entrega no es tuya · RP422 falta registrar el cobro.

-- Ajustes por tienda ---------------------------------------------------------------------------

create table public.store_delivery_settings (
  store_id uuid primary key references public.stores (id) on delete cascade,
  -- Cuándo pasa el pedido a «Listo»: al aceptarlo el repartidor o al confirmar que lo tiene en mano.
  ready_on text not null default 'aceptar' check (ready_on in ('aceptar', 'recoger')),
  -- Instancia de Clerk de la app de reparto: con esto Konpify comprueba el token del repartidor.
  clerk_issuer text check (clerk_issuer is null or (clerk_issuer ~ '^https://[A-Za-z0-9.-]+$' and char_length(clerk_issuer) <= 200)),
  clerk_jwks_url text check (clerk_jwks_url is null or (clerk_jwks_url ~ '^https://' and char_length(clerk_jwks_url) <= 300)),
  clerk_authorized_parties text[] not null default '{}' check (cardinality(clerk_authorized_parties) <= 10),
  -- Punto de salida de las rutas (la cocina) cuando el móvil no da posición.
  start_label text check (start_label is null or char_length(start_label) <= 200),
  start_lat double precision check (start_lat is null or start_lat between -90 and 90),
  start_lng double precision check (start_lng is null or start_lng between -180 and 180),
  updated_at timestamptz not null default now()
);

create trigger store_delivery_settings_updated_at before update on public.store_delivery_settings
  for each row execute function privado.tocar_updated_at();

-- Repartidores ---------------------------------------------------------------------------------

create table public.couriers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text check (phone is null or char_length(phone) between 5 and 30),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  clerk_user_id text check (clerk_user_id is null or char_length(clerk_user_id) between 1 and 100),
  active boolean not null default true,
  vehicle text not null default 'moto' check (vehicle in ('moto', 'coche', 'bici', 'a_pie')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);

create unique index couriers_email_idx on public.couriers (store_id, lower(email));
create unique index couriers_clerk_idx on public.couriers (store_id, clerk_user_id) where clerk_user_id is not null;
create trigger couriers_updated_at before update on public.couriers
  for each row execute function privado.tocar_updated_at();

-- Rutas ----------------------------------------------------------------------------------------

create table public.delivery_routes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  courier_id uuid not null,
  status text not null default 'borrador' check (status in ('borrador', 'en_curso', 'terminada')),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (courier_id, store_id) references public.couriers (id, store_id) on delete cascade
);

-- Un repartidor tiene como mucho una ruta abierta.
create unique index delivery_routes_abierta_idx on public.delivery_routes (courier_id) where status <> 'terminada';

-- Entregas -------------------------------------------------------------------------------------

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null,
  courier_id uuid not null,
  route_id uuid,
  position integer not null default 0,
  status text not null default 'asignada'
    check (status in ('asignada', 'aceptada', 'rechazada', 'en_camino', 'en_destino', 'entregada', 'fallida', 'cancelada')),
  assigned_at timestamptz not null default now(),
  accepted_at timestamptz,
  picked_up_at timestamptz,
  started_at timestamptz,
  arrived_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  closed_at timestamptz,
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 500),
  fail_reason text check (fail_reason is null or char_length(fail_reason) <= 500),
  collected_method text check (collected_method is null or collected_method in ('efectivo', 'datafono')),
  collected_amount_cents bigint check (collected_amount_cents is null or collected_amount_cents >= 0),
  collected_at timestamptz,
  assigned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade,
  foreign key (courier_id, store_id) references public.couriers (id, store_id) on delete cascade,
  foreign key (route_id, store_id) references public.delivery_routes (id, store_id) on delete set null (route_id)
);

-- Un pedido tiene como mucho una entrega viva.
create unique index deliveries_viva_idx on public.deliveries (order_id)
  where status in ('asignada', 'aceptada', 'en_camino', 'en_destino');
create index deliveries_repartidor_idx on public.deliveries (courier_id, status);
create index deliveries_pedido_idx on public.deliveries (order_id, created_at desc);
create index deliveries_ruta_idx on public.deliveries (route_id, position) where route_id is not null;
create trigger deliveries_updated_at before update on public.deliveries
  for each row execute function privado.tocar_updated_at();

-- Idempotencia de la API de reparto: la misma clave del mismo repartidor devuelve la misma respuesta.
create table public.delivery_idempotency (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  courier_id uuid not null,
  key text not null check (char_length(key) between 1 and 255),
  action text not null check (char_length(action) <= 80),
  status integer not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique (courier_id, key),
  foreign key (courier_id, store_id) references public.couriers (id, store_id) on delete cascade
);

-- Permisos: el equipo de la tienda lee; todo se escribe con las funciones de abajo ---------------

alter table public.store_delivery_settings enable row level security;
alter table public.couriers enable row level security;
alter table public.delivery_routes enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_idempotency enable row level security;

revoke all on table public.store_delivery_settings, public.couriers, public.delivery_routes, public.deliveries,
  public.delivery_idempotency from anon, authenticated;
grant select on public.store_delivery_settings, public.couriers, public.delivery_routes, public.deliveries to authenticated;

create policy store_delivery_settings_miembros_leen on public.store_delivery_settings for select to authenticated
  using (privado.es_miembro(store_id));
create policy couriers_miembros_leen on public.couriers for select to authenticated
  using (privado.es_miembro(store_id));
create policy delivery_routes_miembros_leen on public.delivery_routes for select to authenticated
  using (privado.es_miembro(store_id));
create policy deliveries_miembros_leen on public.deliveries for select to authenticated
  using (privado.es_miembro(store_id));

-- Piezas internas ------------------------------------------------------------------------------

-- ¿Es un pedido a domicilio? Misma regla que el panel: tiene dirección y su tarifa no es la de recogida.
create or replace function privado.pedido_es_domicilio(p_pedido uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select o.shipping_address is not null
     and not exists (select 1 from public.order_shipping_lines l where l.order_id = o.id and l.title ~* 'recog')
  from public.orders o where o.id = p_pedido
$$;

-- Avanza el paso de «Entrega» del pedido sin exigir sesión del panel (lo llama la API de reparto).
-- Nunca retrocede: si el pedido ya va por ese paso o más allá, no hace nada. Como
-- public.cambiar_estado_entrega, prepara antes los artículos pendientes a partir de «Listo».
create or replace function privado.fijar_estado_entrega(p_pedido uuid, p_estado text, p_autor text default 'api')
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype;
  v_orden constant text[] := array['preparing', 'ready', 'on_the_way', 'delivered'];
  v_paso integer := array_position(v_orden, p_estado);
  v_actual integer;
  v_preparacion uuid;
  l record;
  v_unidades integer := 0;
begin
  if v_paso is null then raise exception 'Estado de entrega no válido.' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = p_pedido for update;
  if o.id is null then raise exception 'Pedido no encontrado.' using errcode = 'P0002'; end if;
  if o.cancelled_at is not null then raise exception 'El pedido está cancelado.' using errcode = 'P0001'; end if;
  v_actual := coalesce(array_position(v_orden, o.delivery_status), 0);
  if v_actual >= v_paso then return; end if;

  if v_paso >= 2 and o.fulfillment_status <> 'fulfilled' then
    for l in select * from public.order_line_items where order_id = o.id
        and quantity - fulfilled_quantity - restocked_quantity > 0 loop
      if v_preparacion is null then
        insert into public.fulfillments (store_id, order_id) values (o.store_id, o.id) returning id into v_preparacion;
      end if;
      insert into public.fulfillment_line_items (store_id, fulfillment_id, order_line_item_id, quantity)
      values (o.store_id, v_preparacion, l.id, l.quantity - l.fulfilled_quantity - l.restocked_quantity);
      v_unidades := v_unidades + l.quantity - l.fulfilled_quantity - l.restocked_quantity;
      update public.order_line_items set fulfilled_quantity = quantity - restocked_quantity where id = l.id;
    end loop;
    if v_unidades > 0 then
      update public.orders set fulfillment_status = 'fulfilled' where id = o.id;
      perform privado.evento(o.store_id, 'order', o.id, 'order.fulfilled',
        v_unidades || case when v_unidades = 1 then ' artículo preparado.' else ' artículos preparados.' end,
        jsonb_build_object('fulfillment_id', v_preparacion), p_autor);
    end if;
  end if;

  update public.orders set
    delivery_status = p_estado,
    preparing_at = coalesce(preparing_at, case when v_paso = 1 then now() end),
    ready_at = case when v_paso >= 2 then coalesce(ready_at, now()) else ready_at end,
    on_the_way_at = case when v_paso >= 3 then coalesce(on_the_way_at, case when v_paso = 3 then now() end) else on_the_way_at end,
    delivered_at = case when v_paso >= 4 then coalesce(delivered_at, now()) else delivered_at end
  where id = p_pedido;

  perform privado.evento(o.store_id, 'order', o.id, 'order.delivery_status',
    case p_estado
      when 'preparing' then 'Pedido en preparación.'
      when 'ready' then 'Pedido listo.'
      when 'on_the_way' then 'Pedido en camino.'
      else 'Pedido entregado.' end,
    jsonb_build_object('delivery_status', p_estado), p_autor);
end $$;

-- Aviso a la app de reparto. Carga mínima, sin datos del cliente.
create or replace function privado.aviso_reparto(p_tema text, d public.deliveries)
returns void language sql security definer set search_path = '' as $$
  select privado.encolar_webhook(d.store_id, 'deliveries/' || p_tema,
    jsonb_build_object('id', d.id, 'courier_id', d.courier_id, 'status', d.status))
$$;

-- Suceso de reparto en la cronología del pedido.
create or replace function privado.suceso_reparto(
  d public.deliveries, p_clase text, p_mensaje text, p_autor text, p_critico boolean default false, p_extra jsonb default '{}'
) returns void language sql security definer set search_path = '' as $$
  select privado.evento(d.store_id, 'order', d.order_id, p_clase, p_mensaje,
    jsonb_build_object('delivery_id', d.id, 'courier_id', d.courier_id) || p_extra, p_autor, p_critico)
$$;

-- La entrega del repartidor, bloqueada para escribir. RP403 si es de otro.
create or replace function privado.entrega_del_repartidor(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns public.deliveries language plpgsql security definer set search_path = '' as $$
declare d public.deliveries%rowtype;
begin
  select * into d from public.deliveries where id = p_entrega and store_id = p_tienda for update;
  if d.id is null then raise exception 'Entrega no encontrada.' using errcode = 'P0002'; end if;
  if d.courier_id <> p_repartidor then raise exception 'Este pedido no es tuyo.' using errcode = 'RP403'; end if;
  if not exists (select 1 from public.couriers c where c.id = p_repartidor and c.store_id = p_tienda and c.active) then
    raise exception 'Tu cuenta de repartidor no está activa.' using errcode = 'RP403';
  end if;
  return d;
end $$;

-- Cierra la ruta cuando ya no le queda ninguna entrega por terminar.
create or replace function privado.cerrar_ruta_si_toca(p_ruta uuid)
returns void language sql security definer set search_path = '' as $$
  update public.delivery_routes r set status = 'terminada', finished_at = now()
  where r.id = p_ruta and r.status = 'en_curso'
    and not exists (select 1 from public.deliveries d where d.route_id = r.id and d.status in ('aceptada', 'en_camino', 'en_destino'))
$$;

create or replace function privado.nombre_repartidor(p_repartidor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select name from public.couriers where id = p_repartidor
$$;

-- Asignar y quitar (núcleo; lo usan el panel y el MCP a través de las funciones public.*) ---------

create or replace function privado.reparto_cancelar_viva(p_pedido uuid, p_autor text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deliveries%rowtype;
begin
  select * into d from public.deliveries
  where order_id = p_pedido and status in ('asignada', 'aceptada', 'en_camino', 'en_destino') for update;
  if d.id is null then return; end if;
  update public.deliveries set status = 'cancelada', closed_at = now() where id = d.id returning * into d;
  perform privado.suceso_reparto(d, 'delivery.unassigned',
    'Repartidor quitado: ' || coalesce(privado.nombre_repartidor(d.courier_id), '—') || '.', p_autor);
  perform privado.aviso_reparto('unassigned', d);
  if d.route_id is not null then perform privado.cerrar_ruta_si_toca(d.route_id); end if;
end $$;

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

-- Si la tienda cancela el pedido, su entrega viva se cancela sola y el repartidor recibe el aviso.
create or replace function privado.reparto_al_cancelar_pedido()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform privado.reparto_cancelar_viva(new.id, 'system');
  return null;
end $$;

create trigger orders_reparto_al_cancelar after update of cancelled_at on public.orders
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function privado.reparto_al_cancelar_pedido();

-- Funciones del panel --------------------------------------------------------------------------

create or replace function public.reparto_asignar(p_pedido uuid, p_repartidor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform privado.pedido_del_miembro(p_pedido);
  return privado.reparto_asignar(p_pedido, p_repartidor, (select auth.uid()), 'staff');
end $$;

create or replace function public.reparto_desasignar(p_pedido uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform privado.pedido_del_miembro(p_pedido);
  perform privado.reparto_cancelar_viva(p_pedido, 'staff');
end $$;

-- Asigna varios pedidos al mismo repartidor. Devuelve cuántos se asignaron; los que no se pueden
-- (recogida, cancelados, entregados) se saltan.
create or replace function public.reparto_asignar_varios(p_tienda uuid, p_ids uuid[], p_repartidor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hechos integer := 0;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 250 then
    raise exception 'Elige entre 1 y 250 pedidos.' using errcode = 'P0001';
  end if;
  for v_id in select o.id from public.orders o where o.store_id = p_tienda and o.id = any(p_ids) order by o.number loop
    begin
      perform privado.reparto_asignar(v_id, p_repartidor, (select auth.uid()), 'staff');
      v_hechos := v_hechos + 1;
    exception when sqlstate 'P0001' then null;
    end;
  end loop;
  return v_hechos;
end $$;

create or replace function public.guardar_repartidor(
  p_tienda uuid, p_id uuid, p_nombre text, p_telefono text, p_email text, p_vehiculo text, p_activo boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.couriers where store_id = p_tienda and lower(email) = v_email and id is distinct from p_id) then
    raise exception 'Ya hay un repartidor con ese email.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if (select count(*) from public.couriers where store_id = p_tienda) >= 200 then
      raise exception 'Máximo 200 repartidores por tienda.' using errcode = 'P0001';
    end if;
    insert into public.couriers (store_id, name, phone, email, vehicle, active)
    values (p_tienda, btrim(p_nombre), nullif(btrim(coalesce(p_telefono, '')), ''), v_email, coalesce(p_vehiculo, 'moto'), coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.couriers set
      name = btrim(p_nombre),
      phone = nullif(btrim(coalesce(p_telefono, '')), ''),
      -- Cambiar el email desvincula la cuenta: tendrá que volver a entrar con el nuevo.
      clerk_user_id = case when lower(email) = v_email then clerk_user_id end,
      email = v_email,
      vehicle = coalesce(p_vehiculo, vehicle),
      active = coalesce(p_activo, active)
    where id = p_id and store_id = p_tienda returning id into v_id;
    if v_id is null then raise exception 'Repartidor no encontrado.' using errcode = 'P0002'; end if;
  end if;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), case when p_id is null then 'courier.create' else 'courier.update' end,
          'courier', v_id::text, jsonb_build_object('name', btrim(p_nombre), 'active', coalesce(p_activo, true)));
  return v_id;
end $$;

create or replace function public.guardar_ajustes_reparto(
  p_tienda uuid, p_listo_al text, p_clerk_issuer text, p_clerk_jwks_url text, p_clerk_partes text[],
  p_salida_texto text, p_salida_lat double precision, p_salida_lng double precision
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda cambia los ajustes de reparto.' using errcode = '42501';
  end if;
  insert into public.store_delivery_settings as s
    (store_id, ready_on, clerk_issuer, clerk_jwks_url, clerk_authorized_parties, start_label, start_lat, start_lng)
  values (p_tienda, coalesce(p_listo_al, 'aceptar'), nullif(btrim(coalesce(p_clerk_issuer, '')), ''),
    nullif(btrim(coalesce(p_clerk_jwks_url, '')), ''), coalesce(p_clerk_partes, '{}'),
    nullif(btrim(coalesce(p_salida_texto, '')), ''), p_salida_lat, p_salida_lng)
  on conflict (store_id) do update set
    ready_on = excluded.ready_on, clerk_issuer = excluded.clerk_issuer, clerk_jwks_url = excluded.clerk_jwks_url,
    clerk_authorized_parties = excluded.clerk_authorized_parties,
    start_label = excluded.start_label, start_lat = excluded.start_lat, start_lng = excluded.start_lng;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), 'delivery_settings.update', 'store', p_tienda::text,
          jsonb_build_object('ready_on', coalesce(p_listo_al, 'aceptar'), 'clerk_issuer', nullif(btrim(coalesce(p_clerk_issuer, '')), '')));
end $$;

-- Funciones de la API de reparto (el repartidor ya viene identificado) ---------------------------

-- Primera entrada: une la cuenta de Clerk con el repartidor dado de alta con ese email.
create or replace function privado.reparto_vincular(p_tienda uuid, p_clerk_id text, p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.couriers%rowtype;
begin
  select * into c from public.couriers where store_id = p_tienda and clerk_user_id = p_clerk_id;
  if c.id is null and nullif(btrim(coalesce(p_email, '')), '') is not null then
    update public.couriers set clerk_user_id = p_clerk_id
    where store_id = p_tienda and lower(email) = lower(btrim(p_email)) and clerk_user_id is null and active
    returning * into c;
  end if;
  if c.id is null or not c.active then
    raise exception 'Tu cuenta no está dada de alta como repartidor.' using errcode = 'RP403';
  end if;
  return c.id;
end $$;

create or replace function privado.reparto_aceptar(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
  v_ruta uuid;
  v_listo text;
begin
  if d.status = 'aceptada' then return; end if;
  if d.status <> 'asignada' then raise exception 'Este pedido ya no se puede aceptar.' using errcode = 'RP409'; end if;

  select id into v_ruta from public.delivery_routes where courier_id = p_repartidor and status <> 'terminada' for update;
  if v_ruta is null then
    insert into public.delivery_routes (store_id, courier_id) values (p_tienda, p_repartidor) returning id into v_ruta;
  end if;
  update public.deliveries set status = 'aceptada', accepted_at = now(), route_id = v_ruta,
    position = coalesce((select max(position) + 1 from public.deliveries x where x.route_id = v_ruta), 0)
  where id = d.id returning * into d;

  select ready_on into v_listo from public.store_delivery_settings where store_id = p_tienda;
  if coalesce(v_listo, 'aceptar') = 'aceptar' then perform privado.fijar_estado_entrega(d.order_id, 'ready', 'api'); end if;
  perform privado.suceso_reparto(d, 'delivery.accepted', privado.nombre_repartidor(p_repartidor) || ' ha aceptado el pedido.', 'api');
  perform privado.aviso_reparto('updated', d);
end $$;

-- «Lo tengo en mano»: con el ajuste «recoger», es lo que pasa el pedido a «Listo».
create or replace function privado.reparto_recoger(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
begin
  if d.status <> 'aceptada' then raise exception 'Acepta el pedido antes de recogerlo.' using errcode = 'RP409'; end if;
  if d.picked_up_at is not null then return; end if;
  update public.deliveries set picked_up_at = now() where id = d.id returning * into d;
  perform privado.fijar_estado_entrega(d.order_id, 'ready', 'api');
  perform privado.suceso_reparto(d, 'delivery.picked_up', privado.nombre_repartidor(p_repartidor) || ' ha recogido el pedido.', 'api');
end $$;

create or replace function privado.reparto_rechazar(p_tienda uuid, p_repartidor uuid, p_entrega uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
begin
  if d.status = 'rechazada' then return; end if;
  if d.status not in ('asignada', 'aceptada') then
    raise exception 'Este pedido ya está en reparto: usa «No entregado».' using errcode = 'RP409';
  end if;
  if v_motivo = '' then raise exception 'Indica el motivo.' using errcode = 'P0001'; end if;
  update public.deliveries set status = 'rechazada', reject_reason = v_motivo, closed_at = now()
  where id = d.id returning * into d;
  perform privado.suceso_reparto(d, 'delivery.rejected',
    privado.nombre_repartidor(p_repartidor) || ' no puede llevar el pedido: ' || v_motivo, 'api', true,
    jsonb_build_object('reason', v_motivo));
  perform privado.aviso_reparto('updated', d);
  if d.route_id is not null then perform privado.cerrar_ruta_si_toca(d.route_id); end if;
end $$;

-- Inicia (o reanuda con pedidos nuevos) la ruta: todas las entregas aceptadas pasan a «En camino».
create or replace function privado.reparto_iniciar_ruta(p_tienda uuid, p_repartidor uuid, p_ruta uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r public.delivery_routes%rowtype;
  d public.deliveries%rowtype;
  v_hechos integer := 0;
begin
  select * into r from public.delivery_routes where id = p_ruta and store_id = p_tienda for update;
  if r.id is null then raise exception 'Ruta no encontrada.' using errcode = 'P0002'; end if;
  if r.courier_id <> p_repartidor then raise exception 'Esta ruta no es tuya.' using errcode = 'RP403'; end if;
  if not exists (select 1 from public.couriers c where c.id = p_repartidor and c.active) then
    raise exception 'Tu cuenta de repartidor no está activa.' using errcode = 'RP403';
  end if;
  if r.status = 'terminada' then raise exception 'La ruta ya está terminada.' using errcode = 'RP409'; end if;

  for d in select * from public.deliveries where route_id = r.id and status = 'aceptada' order by position, accepted_at for update loop
    update public.deliveries set status = 'en_camino', started_at = now() where id = d.id returning * into d;
    perform privado.fijar_estado_entrega(d.order_id, 'on_the_way', 'api');
    perform privado.suceso_reparto(d, 'delivery.started', privado.nombre_repartidor(p_repartidor) || ' ha salido con el pedido.', 'api');
    perform privado.aviso_reparto('updated', d);
    v_hechos := v_hechos + 1;
  end loop;
  if v_hechos = 0 and r.status = 'borrador' then
    raise exception 'No hay pedidos aceptados en la ruta.' using errcode = 'RP409';
  end if;
  update public.delivery_routes set status = 'en_curso', started_at = coalesce(started_at, now()) where id = r.id;
  return v_hechos;
end $$;

create or replace function privado.reparto_llegar(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
begin
  if d.status = 'en_destino' then return; end if;
  if d.status <> 'en_camino' then raise exception 'Inicia la ruta antes de marcar la llegada.' using errcode = 'RP409'; end if;
  update public.deliveries set status = 'en_destino', arrived_at = now() where id = d.id returning * into d;
  perform privado.suceso_reparto(d, 'delivery.arrived', privado.nombre_repartidor(p_repartidor) || ' ha llegado al destino.', 'api');
  perform privado.aviso_reparto('updated', d);
end $$;

-- Registra un cobro que el repartidor ya hizo en mano o con el datáfono. No mueve dinero.
create or replace function privado.reparto_cobrar(p_tienda uuid, p_repartidor uuid, p_entrega uuid, p_metodo text, p_importe bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
  o public.orders%rowtype;
begin
  if p_metodo is null or p_metodo not in ('efectivo', 'datafono') then
    raise exception 'Método de cobro no válido.' using errcode = 'P0001';
  end if;
  if d.collected_at is not null then
    if d.collected_method = p_metodo then return; end if;
    raise exception 'El cobro ya está registrado.' using errcode = 'RP409';
  end if;
  if d.status not in ('en_camino', 'en_destino') then
    raise exception 'El cobro se registra al entregar el pedido.' using errcode = 'RP409';
  end if;
  select * into o from public.orders where id = d.order_id for update;
  if o.financial_status <> 'pending' then raise exception 'Este pedido ya está pagado.' using errcode = 'RP409'; end if;
  if p_importe is not null and p_importe <> o.total_cents then
    raise exception 'El importe cobrado no coincide con el total del pedido (%).', privado.dinero(o.total_cents, o.currency)
      using errcode = 'P0001';
  end if;

  perform privado.registrar_cobro(o.id, 'manual', null, 'api');
  update public.deliveries set collected_method = p_metodo, collected_amount_cents = o.total_cents, collected_at = now()
  where id = d.id returning * into d;
  perform privado.suceso_reparto(d, 'delivery.collected',
    privado.nombre_repartidor(p_repartidor) || ' ha cobrado ' || privado.dinero(o.total_cents, o.currency)
      || case p_metodo when 'efectivo' then ' en efectivo.' else ' con datáfono.' end,
    'api', false, jsonb_build_object('method', p_metodo, 'amount_cents', o.total_cents));
  perform privado.aviso_reparto('updated', d);
end $$;

create or replace function privado.reparto_entregar(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
begin
  if d.status = 'entregada' then return; end if;
  if d.status not in ('en_camino', 'en_destino') then
    raise exception 'Inicia la ruta antes de entregar.' using errcode = 'RP409';
  end if;
  if (select financial_status from public.orders where id = d.order_id) = 'pending' then
    raise exception 'Registra el cobro antes de entregar.' using errcode = 'RP422';
  end if;
  update public.deliveries set status = 'entregada', arrived_at = coalesce(arrived_at, now()), delivered_at = now(), closed_at = now()
  where id = d.id returning * into d;
  perform privado.fijar_estado_entrega(d.order_id, 'delivered', 'api');
  perform privado.suceso_reparto(d, 'delivery.delivered', privado.nombre_repartidor(p_repartidor) || ' ha entregado el pedido.', 'api');
  perform privado.aviso_reparto('updated', d);
  if d.route_id is not null then perform privado.cerrar_ruta_si_toca(d.route_id); end if;
end $$;

-- «No entregado»: el pedido se queda «En camino» y salta un suceso crítico para que decida la tienda.
create or replace function privado.reparto_fallar(p_tienda uuid, p_repartidor uuid, p_entrega uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.deliveries%rowtype := privado.entrega_del_repartidor(p_tienda, p_repartidor, p_entrega);
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
begin
  if d.status = 'fallida' then return; end if;
  if d.status not in ('en_camino', 'en_destino') then
    raise exception 'Solo se marca «No entregado» un pedido en reparto.' using errcode = 'RP409';
  end if;
  if v_motivo = '' then raise exception 'Indica el motivo.' using errcode = 'P0001'; end if;
  update public.deliveries set status = 'fallida', fail_reason = v_motivo, failed_at = now(), closed_at = now()
  where id = d.id returning * into d;
  perform privado.suceso_reparto(d, 'delivery.failed',
    'No entregado (' || privado.nombre_repartidor(p_repartidor) || '): ' || v_motivo, 'api', true,
    jsonb_build_object('reason', v_motivo));
  perform privado.aviso_reparto('updated', d);
  if d.route_id is not null then perform privado.cerrar_ruta_si_toca(d.route_id); end if;
end $$;

-- Nuevo orden de las paradas pendientes de la ruta. Hay que mandarlas todas, sin repetir.
create or replace function privado.reparto_reordenar(p_tienda uuid, p_repartidor uuid, p_ruta uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.delivery_routes%rowtype;
  v_pendientes uuid[];
begin
  select * into r from public.delivery_routes where id = p_ruta and store_id = p_tienda for update;
  if r.id is null then raise exception 'Ruta no encontrada.' using errcode = 'P0002'; end if;
  if r.courier_id <> p_repartidor then raise exception 'Esta ruta no es tuya.' using errcode = 'RP403'; end if;
  if r.status = 'terminada' then raise exception 'La ruta ya está terminada.' using errcode = 'RP409'; end if;
  select coalesce(array_agg(id order by id), '{}') into v_pendientes from public.deliveries
  where route_id = r.id and status in ('aceptada', 'en_camino', 'en_destino');
  if v_pendientes is distinct from (select coalesce(array_agg(x order by x), '{}') from (select distinct unnest(p_ids) as x) s)
     or cardinality(v_pendientes) <> coalesce(cardinality(p_ids), 0) then
    raise exception 'El orden tiene que incluir todas las paradas pendientes de la ruta, una vez cada una.' using errcode = 'P0001';
  end if;
  update public.deliveries d set position = s.pos - 1
  from unnest(p_ids) with ordinality as s(id, pos) where d.id = s.id;
end $$;

-- Permisos de las funciones ----------------------------------------------------------------------

revoke all on function
  privado.pedido_es_domicilio(uuid), privado.fijar_estado_entrega(uuid, text, text),
  privado.aviso_reparto(text, public.deliveries),
  privado.suceso_reparto(public.deliveries, text, text, text, boolean, jsonb),
  privado.entrega_del_repartidor(uuid, uuid, uuid), privado.cerrar_ruta_si_toca(uuid), privado.nombre_repartidor(uuid),
  privado.reparto_cancelar_viva(uuid, text), privado.reparto_al_cancelar_pedido(), privado.reparto_asignar(uuid, uuid, uuid, text),
  privado.reparto_vincular(uuid, text, text), privado.reparto_aceptar(uuid, uuid, uuid), privado.reparto_recoger(uuid, uuid, uuid),
  privado.reparto_rechazar(uuid, uuid, uuid, text), privado.reparto_iniciar_ruta(uuid, uuid, uuid),
  privado.reparto_llegar(uuid, uuid, uuid), privado.reparto_cobrar(uuid, uuid, uuid, text, bigint),
  privado.reparto_entregar(uuid, uuid, uuid), privado.reparto_fallar(uuid, uuid, uuid, text),
  privado.reparto_reordenar(uuid, uuid, uuid, uuid[])
from public, anon, authenticated;

revoke all on function
  public.reparto_asignar(uuid, uuid), public.reparto_desasignar(uuid), public.reparto_asignar_varios(uuid, uuid[], uuid),
  public.guardar_repartidor(uuid, uuid, text, text, text, text, boolean),
  public.guardar_ajustes_reparto(uuid, text, text, text, text[], text, double precision, double precision)
from public, anon, authenticated;
grant execute on function
  public.reparto_asignar(uuid, uuid), public.reparto_desasignar(uuid), public.reparto_asignar_varios(uuid, uuid[], uuid),
  public.guardar_repartidor(uuid, uuid, text, text, text, text, boolean),
  public.guardar_ajustes_reparto(uuid, text, text, text, text[], text, double precision, double precision)
to authenticated;
