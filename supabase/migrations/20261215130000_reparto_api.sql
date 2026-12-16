-- API de reparto (2026-12-16): clave propia de la app de repartidores y lecturas para /api/v1/reparto.
--
-- La app de reparto usa una clave de servidor (kp_srv_…) que solo tiene el alcance `reparto`: no crea
-- checkouts ni pedidos, y la clave de la web de la tienda no puede tocar entregas.
--
-- Privacidad: el nombre, el teléfono, la dirección, la nota y los artículos del pedido solo salen cuando
-- la entrega está aceptada (o en reparto) por ese repartidor, y dejan de salir 2 horas después de
-- entregada o fallida. Antes de aceptar solo se ve la zona, el número de artículos, el total y si hay
-- que cobrar. La regla vive aquí, en una sola función, para poder probarla.

create or replace function public.crear_clave_api(
  p_tienda uuid, p_tipo text, p_nombre text, p_prefijo text, p_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_clave uuid;
  v_kind text := case when p_tipo in ('mcp_read', 'mcp_write') then 'mcp' when p_tipo = 'server_reparto' then 'server' else p_tipo end;
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda gestiona las claves.' using errcode = '42501';
  end if;
  if p_tipo not in ('read', 'server', 'public', 'mcp_read', 'mcp_write', 'server_reparto') then
    raise exception 'Tipo de clave no válido.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.api_keys where store_id = p_tienda and revoked_at is null) >= 20 then
    raise exception 'Máximo 20 claves activas por tienda. Revoca alguna antes.' using errcode = 'P0001';
  end if;

  insert into public.api_keys (store_id, kind, name, prefix, key_hash, scopes, created_by)
  values (
    p_tienda, v_kind, btrim(p_nombre), p_prefijo, p_hash,
    case p_tipo
      when 'read' then array['catalog:read', 'events:write']
      when 'server' then array['checkouts:write', 'orders:read', 'orders:write', 'customers:write']
      when 'server_reparto' then array['reparto']
      when 'public' then array['events:write']
      when 'mcp_read' then array['mcp:read']
      else array['mcp:read', 'mcp:write']
    end,
    v_usuario
  )
  returning id into v_clave;

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, v_usuario, 'api_key.create', 'api_key', v_clave::text,
          jsonb_build_object('kind', v_kind, 'type', p_tipo, 'name', btrim(p_nombre), 'prefix', p_prefijo));

  return v_clave;
end $$;

-- Valor de un atributo personalizado del pedido ([{key, value}]).
create or replace function privado.atributo_pedido(p_atributos jsonb, p_clave text)
returns text language sql immutable set search_path = '' as $$
  select a ->> 'value' from jsonb_array_elements(coalesce(p_atributos, '[]'::jsonb)) a where a ->> 'key' = p_clave limit 1
$$;

-- Una entrega tal como la ve su repartidor.
create or replace function privado.reparto_entrega_json(d public.deliveries)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders%rowtype;
  v_dir jsonb;
  v_ve_datos boolean;
  v_base jsonb;
begin
  select * into o from public.orders where id = d.order_id;
  v_dir := coalesce(o.shipping_address, '{}'::jsonb);
  v_ve_datos := d.status in ('aceptada', 'en_camino', 'en_destino')
    or (d.status in ('entregada', 'fallida') and d.closed_at > now() - interval '2 hours');

  v_base := jsonb_build_object(
    'id', d.id,
    'status', d.status,
    'route_id', d.route_id,
    'position', d.position,
    'order', jsonb_build_object('name', o.name, 'number', o.number, 'cancelled', o.cancelled_at is not null,
      'delivery_status', o.delivery_status, 'created_at', o.processed_at),
    'area', jsonb_build_object('zip', v_dir ->> 'zip', 'city', v_dir ->> 'city'),
    'items_count', (select coalesce(sum(l.quantity), 0)::int from public.order_line_items l where l.order_id = o.id),
    'total_cents', o.total_cents,
    'currency', o.currency,
    'payment', jsonb_build_object(
      'paid', o.financial_status <> 'pending',
      'method', o.payment_method,
      'to_collect_cents', case when o.financial_status = 'pending' then o.total_cents else 0 end,
      'pays_with', privado.atributo_pedido(o.custom_attributes, 'paga_con'),
      'change', privado.atributo_pedido(o.custom_attributes, 'cambio'),
      'collected_method', d.collected_method,
      'collected_amount_cents', d.collected_amount_cents,
      'collected_at', d.collected_at),
    'times', jsonb_build_object('assigned', d.assigned_at, 'accepted', d.accepted_at, 'picked_up', d.picked_up_at,
      'started', d.started_at, 'arrived', d.arrived_at, 'delivered', d.delivered_at, 'failed', d.failed_at),
    'reject_reason', d.reject_reason,
    'fail_reason', d.fail_reason,
    'details_visible', v_ve_datos
  );
  if not v_ve_datos then return v_base; end if;

  return v_base || jsonb_build_object(
    'customer', jsonb_build_object(
      'name', nullif(btrim(coalesce(v_dir ->> 'name', concat_ws(' ', v_dir ->> 'first_name', v_dir ->> 'last_name'))), ''),
      'phone', coalesce(nullif(o.phone, ''), v_dir ->> 'phone')),
    'address', jsonb_build_object('address1', v_dir ->> 'address1', 'address2', v_dir ->> 'address2',
      'zip', v_dir ->> 'zip', 'city', v_dir ->> 'city', 'province', v_dir ->> 'province'),
    'note', o.note,
    'custom_attributes', o.custom_attributes,
    'line_items', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'variant_title', l.variant_title, 'quantity', l.quantity)
      order by l.position), '[]'::jsonb) from public.order_line_items l where l.order_id = o.id)
  );
end $$;

-- Entregas del repartidor: «activas» (por aceptar o en marcha) u «hoy» (además, las cerradas hoy).
create or replace function privado.reparto_entregas(p_tienda uuid, p_repartidor uuid, p_filtro text default 'activas')
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(privado.reparto_entrega_json(d)
    order by array_position(array['asignada', 'aceptada', 'en_camino', 'en_destino'], d.status) nulls last, d.position, d.assigned_at), '[]'::jsonb)
  from public.deliveries d
  where d.store_id = p_tienda and d.courier_id = p_repartidor
    and (d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')
      or (p_filtro = 'hoy' and d.status in ('entregada', 'fallida')
        and d.closed_at >= date_trunc('day', now() at time zone (select timezone from public.stores where id = p_tienda))
              at time zone (select timezone from public.stores where id = p_tienda)))
$$;

create or replace function privado.reparto_entrega(p_tienda uuid, p_repartidor uuid, p_entrega uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.deliveries%rowtype;
begin
  select * into d from public.deliveries where id = p_entrega and store_id = p_tienda;
  if d.id is null then raise exception 'Entrega no encontrada.' using errcode = 'P0002'; end if;
  if d.courier_id <> p_repartidor then raise exception 'Este pedido no es tuyo.' using errcode = 'RP403'; end if;
  return privado.reparto_entrega_json(d);
end $$;

-- La ruta abierta del repartidor con sus paradas pendientes en orden, o null si no tiene.
create or replace function privado.reparto_ruta(p_tienda uuid, p_repartidor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'started_at', r.started_at,
    'stops', (select coalesce(jsonb_agg(privado.reparto_entrega_json(d) order by d.position, d.accepted_at), '[]'::jsonb)
              from public.deliveries d where d.route_id = r.id and d.status in ('aceptada', 'en_camino', 'en_destino')),
    'done', (select count(*)::int from public.deliveries d where d.route_id = r.id and d.status = 'entregada'),
    'failed', (select count(*)::int from public.deliveries d where d.route_id = r.id and d.status = 'fallida'),
    'collected', (select coalesce(jsonb_object_agg(x.collected_method, x.total), '{}'::jsonb) from (
        select d.collected_method, sum(d.collected_amount_cents) as total from public.deliveries d
        where d.route_id = r.id and d.collected_method is not null group by d.collected_method) x)
  )
  from public.delivery_routes r
  where r.store_id = p_tienda and r.courier_id = p_repartidor and r.status <> 'terminada'
$$;

-- El repartidor y lo que la app necesita saber de la tienda.
create or replace function privado.reparto_yo(p_tienda uuid, p_repartidor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'courier', jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'vehicle', c.vehicle),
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

-- Entregas en curso de la tienda (panel y MCP). Sin datos del cliente.
create or replace function public.reparto_en_curso(p_tienda uuid)
returns table (
  delivery_id uuid, status text, order_id uuid, order_name text, courier_id uuid, courier_name text,
  assigned_at timestamptz, accepted_at timestamptz, started_at timestamptz, arrived_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  return query
    select d.id, d.status, d.order_id, o.name, d.courier_id, c.name, d.assigned_at, d.accepted_at, d.started_at, d.arrived_at
    from public.deliveries d
    join public.orders o on o.id = d.order_id
    join public.couriers c on c.id = d.courier_id
    where d.store_id = p_tienda and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')
    order by d.assigned_at;
end $$;

revoke all on function
  privado.atributo_pedido(jsonb, text), privado.reparto_entrega_json(public.deliveries),
  privado.reparto_entregas(uuid, uuid, text), privado.reparto_entrega(uuid, uuid, uuid),
  privado.reparto_ruta(uuid, uuid), privado.reparto_yo(uuid, uuid)
from public, anon, authenticated;
revoke all on function public.reparto_en_curso(uuid) from public, anon, authenticated;
grant execute on function public.reparto_en_curso(uuid) to authenticated;
