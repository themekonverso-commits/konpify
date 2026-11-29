-- Bloque 8 · Sesiones de la tienda y métricas del dashboard.
--
-- Privacidad (RGPD y ePrivacy): la tienda solo envía eventos si el visitante ha dado
-- su consentimiento. No se guarda IP, ni país, ni un identificador de visitante: solo
-- un id de sesión aleatorio que la tienda rota a los 30 minutos de inactividad. Las
-- sesiones se purgan a los 14 meses (privado.purgar_sesiones, para un cron diario).

create table public.storefront_sessions (
  id uuid primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  landing_path text check (char_length(landing_path) <= 512),
  referrer_host text check (char_length(referrer_host) <= 255),
  utm jsonb,
  device text not null default 'other' check (device in ('mobile', 'tablet', 'desktop', 'other')),
  page_views integer not null default 0 check (page_views >= 0),
  reached_cart boolean not null default false,
  reached_checkout boolean not null default false,
  order_id uuid,
  unique (id, store_id),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete set null (order_id)
);

create index storefront_sessions_inicio_idx on public.storefront_sessions (store_id, started_at);
create index storefront_sessions_vivo_idx on public.storefront_sessions (store_id, last_seen_at);

-- Registra un evento de la tienda. Solo con una clave de lectura (rol anon con la tienda
-- en los claims). Devuelve 'ok', o 'expirada' si la sesión ya no admite eventos y la
-- tienda debe empezar otra. Una sesión de otra tienda nunca se toca ni se revela.
create or replace function public.registrar_evento_sesion(
  p_sesion uuid, p_tipo text, p_ruta text, p_referente text, p_utm jsonb, p_dispositivo text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_tienda uuid := privado.tienda_api();
  s public.storefront_sessions%rowtype;
  v_utm jsonb;
begin
  if v_tienda is null then raise exception 'Clave no válida.' using errcode = '42501'; end if;
  if p_tipo not in ('page_view', 'cart_viewed', 'checkout_started') then
    raise exception 'Tipo de evento no válido.' using errcode = 'P0001';
  end if;

  select * into s from public.storefront_sessions where id = p_sesion for update;
  if s.id is not null then
    if s.store_id <> v_tienda or s.last_seen_at < now() - interval '30 minutes' or s.started_at < now() - interval '24 hours' then
      return 'expirada';
    end if;
    update public.storefront_sessions set
      last_seen_at = now(),
      page_views = page_views + (p_tipo = 'page_view')::int,
      reached_cart = reached_cart or p_tipo in ('cart_viewed', 'checkout_started'),
      reached_checkout = reached_checkout or p_tipo = 'checkout_started'
    where id = p_sesion;
    return 'ok';
  end if;

  -- Solo source, medium y campaign, recortados. Nada más de la URL.
  if jsonb_typeof(p_utm) = 'object' then
    v_utm := jsonb_strip_nulls(jsonb_build_object(
      'source', left(p_utm ->> 'source', 100), 'medium', left(p_utm ->> 'medium', 100), 'campaign', left(p_utm ->> 'campaign', 100)));
    if v_utm = '{}'::jsonb then v_utm := null; end if;
  end if;

  insert into public.storefront_sessions (id, store_id, landing_path, referrer_host, utm, device, page_views, reached_cart, reached_checkout)
  values (p_sesion, v_tienda, left(p_ruta, 512), left(p_referente, 255), v_utm,
    case when p_dispositivo in ('mobile', 'tablet', 'desktop') then p_dispositivo else 'other' end,
    (p_tipo = 'page_view')::int, p_tipo in ('cart_viewed', 'checkout_started'), p_tipo = 'checkout_started')
  on conflict (id) do nothing;
  return 'ok';
end $$;

create or replace function privado.purgar_sesiones()
returns integer language sql security definer set search_path = '' as $$
  with borradas as (delete from public.storefront_sessions where started_at < now() - interval '14 months' returning 1)
  select count(*)::int from borradas
$$;

-- Métricas ------------------------------------------------------------------------------

-- Cifras de un rango [desde, hasta) ya en timestamptz.
create or replace function privado.cifras_periodo(p_tienda uuid, p_desde timestamptz, p_hasta timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  with pedidos as (
    select o.id, o.total_received_cents - o.total_refunded_cents as neto
    from public.orders o
    where o.store_id = p_tienda and not o.test and o.cancelled_at is null and o.total_received_cents > 0
      and o.processed_at >= p_desde and o.processed_at < p_hasta
  ),
  sesiones as (
    select s.id, s.order_id from public.storefront_sessions s
    where s.store_id = p_tienda and s.started_at >= p_desde and s.started_at < p_hasta
  )
  select jsonb_build_object(
    'ventas_cents', coalesce((select sum(neto) from pedidos), 0),
    'pedidos', (select count(*) from pedidos),
    'sesiones', (select count(*) from sesiones),
    'sesiones_con_pedido', (select count(*) from sesiones where order_id in (select id from pedidos))
  )
$$;

-- Métricas del dashboard por días de calendario en la zona horaria de la tienda.
create or replace function public.metricas_panel(p_tienda uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_zona text;
  v_dias integer := p_hasta - p_desde + 1;
  v_inicio timestamptz;
  v_fin timestamptz;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_hasta < p_desde or v_dias > 366 then raise exception 'Rango de fechas no válido.' using errcode = 'P0001'; end if;
  select timezone into v_zona from public.stores where id = p_tienda;
  v_inicio := p_desde::timestamp at time zone v_zona;
  v_fin := (p_hasta + 1)::timestamp at time zone v_zona;

  return jsonb_build_object(
    'zona', v_zona,
    'actual', privado.cifras_periodo(p_tienda, v_inicio, v_fin),
    'anterior', privado.cifras_periodo(p_tienda, ((p_desde - v_dias)::timestamp at time zone v_zona), v_inicio),
    'en_vivo', (select count(*) from public.storefront_sessions
                where store_id = p_tienda and last_seen_at > now() - interval '5 minutes'),
    'serie', (
      select jsonb_agg(jsonb_build_object('dia', d::date) || privado.cifras_periodo(
        p_tienda, d::timestamp at time zone v_zona, (d + interval '1 day')::timestamp at time zone v_zona) order by d)
      from generate_series(p_desde::timestamp, p_hasta::timestamp, interval '1 day') d
    )
  );
end $$;

-- Los importes de la cronología con el símbolo del euro (antes «44,93 EUR»).
create or replace function privado.dinero(p_centimos bigint, p_moneda text)
returns text language sql immutable set search_path = '' as $$
  select to_char(p_centimos / 100.0, 'FM999G999G990D00') || case p_moneda when 'EUR' then ' €' else ' ' || p_moneda end
$$;

-- Permisos ------------------------------------------------------------------------------

revoke all on table public.storefront_sessions from anon, authenticated;
grant select (id, store_id, started_at, last_seen_at, landing_path, referrer_host, utm, device, page_views, reached_cart, reached_checkout, order_id)
  on public.storefront_sessions to authenticated;
alter table public.storefront_sessions enable row level security;
create policy storefront_sessions_miembros_leen on public.storefront_sessions for select to authenticated
  using (privado.es_miembro(store_id));

revoke all on function public.registrar_evento_sesion(uuid, text, text, text, jsonb, text), public.metricas_panel(uuid, date, date) from public, anon, authenticated;
grant execute on function public.registrar_evento_sesion(uuid, text, text, text, jsonb, text) to anon;
grant execute on function public.metricas_panel(uuid, date, date) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
