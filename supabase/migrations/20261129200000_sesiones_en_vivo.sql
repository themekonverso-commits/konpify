-- Estadísticas · fase A · Datos de sesión para informes y vista en tiempo real.
--
-- Qué añade a storefront_sessions:
--   · Ubicación APROXIMADA: país, región, ciudad y coordenadas redondeadas a 1 decimal
--     (~10 km). Se leen de las cabeceras de geolocalización del alojamiento en cada evento;
--     la IP no llega nunca a la base de datos.
--   · Fuente clasificada (directo, buscador, redes, email, referente, de pago) y su nombre.
--   · Tipo de la página de destino (inicio, producto, colección, búsqueda, página).
--   · Carrito: artículos y cuándo cambió; pago: cuándo empezó; vistas de producto.
-- Sigue haciendo falta el consentimiento del visitante: la tienda solo llama a POST /events
-- si lo ha dado (el endpoint exige `consent: true`).

alter table public.storefront_sessions
  add column country_code text check (country_code ~ '^[A-Z]{2}$'),
  add column region text check (char_length(region) <= 100),
  add column city text check (char_length(city) <= 100),
  add column latitude numeric(4, 1) check (latitude between -90 and 90),
  add column longitude numeric(4, 1) check (longitude between -180 and 180),
  add column source_type text not null default 'direct'
    check (source_type in ('direct', 'search', 'social', 'email', 'referral', 'paid')),
  add column source_name text check (char_length(source_name) <= 100),
  add column landing_type text not null default 'other'
    check (landing_type in ('home', 'product', 'collection', 'search', 'cart', 'page', 'other')),
  add column product_views integer not null default 0 check (product_views >= 0),
  add column cart_items integer not null default 0 check (cart_items between 0 and 10000),
  add column cart_updated_at timestamptz,
  add column checkout_at timestamptz,
  -- Solo con coordenadas completas.
  add constraint storefront_sessions_coordenadas check ((latitude is null) = (longitude is null));

create index storefront_sessions_pais_idx on public.storefront_sessions (store_id, country_code, started_at);

drop function public.registrar_evento_sesion(uuid, text, text, text, jsonb, text);

-- Registra un evento de la tienda. Solo con una clave de lectura (rol anon con la tienda en
-- los claims). Devuelve 'ok', o 'expirada' si la sesión ya no admite eventos y la tienda debe
-- empezar otra. Una sesión de otra tienda nunca se toca ni se revela.
--
-- p_datos (ya clasificados por el servidor; aquí solo se validan y recortan):
--   ruta, referente (solo dominio), utm {source, medium, campaign}, dispositivo,
--   fuente_tipo, fuente_nombre, tipo_pagina, articulos (cart_updated),
--   ubicacion {pais, region, ciudad, lat, lon}
-- La ubicación y la fuente se fijan con el PRIMER evento, como la página de destino.
create or replace function public.registrar_evento_sesion(p_sesion uuid, p_tipo text, p_datos jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_tienda uuid := privado.tienda_api();
  s public.storefront_sessions%rowtype;
  d jsonb := coalesce(p_datos, '{}'::jsonb);
  u jsonb := case when jsonb_typeof(p_datos -> 'ubicacion') = 'object' then p_datos -> 'ubicacion' end;
  v_utm jsonb;
  v_articulos integer;
  v_vista boolean := p_tipo in ('page_view', 'product_viewed');
  v_pais text;
  v_lat numeric;
  v_lon numeric;
begin
  if v_tienda is null then raise exception 'Clave no válida.' using errcode = '42501'; end if;
  if p_tipo not in ('page_view', 'product_viewed', 'cart_updated', 'cart_viewed', 'checkout_started') then
    raise exception 'Tipo de evento no válido.' using errcode = 'P0001';
  end if;
  if p_tipo = 'cart_updated' then
    if coalesce(jsonb_typeof(d -> 'articulos'), '') <> 'number' then
      raise exception 'cart_updated necesita el número de artículos.' using errcode = 'P0001';
    end if;
    v_articulos := least(greatest((d ->> 'articulos')::numeric, 0), 10000)::int;
  end if;

  select * into s from public.storefront_sessions where id = p_sesion for update;
  if s.id is not null then
    if s.store_id <> v_tienda or s.last_seen_at < now() - interval '30 minutes' or s.started_at < now() - interval '24 hours' then
      return 'expirada';
    end if;
    update public.storefront_sessions set
      last_seen_at = now(),
      page_views = page_views + v_vista::int,
      product_views = product_views + (p_tipo = 'product_viewed')::int,
      cart_items = coalesce(v_articulos, cart_items),
      cart_updated_at = case when p_tipo = 'cart_updated' then now() else cart_updated_at end,
      reached_cart = reached_cart or p_tipo in ('cart_viewed', 'checkout_started') or coalesce(v_articulos, 0) > 0,
      reached_checkout = reached_checkout or p_tipo = 'checkout_started',
      checkout_at = case when p_tipo = 'checkout_started' then coalesce(checkout_at, now()) else checkout_at end
    where id = p_sesion;
    return 'ok';
  end if;

  -- Solo source, medium y campaign, recortados. Nada más de la URL.
  if jsonb_typeof(d -> 'utm') = 'object' then
    v_utm := jsonb_strip_nulls(jsonb_build_object(
      'source', left(d -> 'utm' ->> 'source', 100), 'medium', left(d -> 'utm' ->> 'medium', 100),
      'campaign', left(d -> 'utm' ->> 'campaign', 100)));
    if v_utm = '{}'::jsonb then v_utm := null; end if;
  end if;

  -- Ubicación: país ISO de 2 letras; coordenadas solo si las dos son válidas, a 1 decimal.
  if u is not null then
    v_pais := case when upper(u ->> 'pais') ~ '^[A-Z]{2}$' then upper(u ->> 'pais') end;
    if jsonb_typeof(u -> 'lat') = 'number' and jsonb_typeof(u -> 'lon') = 'number'
       and (u ->> 'lat')::numeric between -90 and 90 and (u ->> 'lon')::numeric between -180 and 180 then
      v_lat := round((u ->> 'lat')::numeric, 1);
      v_lon := round((u ->> 'lon')::numeric, 1);
    end if;
  end if;

  insert into public.storefront_sessions (
    id, store_id, landing_path, referrer_host, utm, device, page_views, product_views,
    reached_cart, reached_checkout, cart_items, cart_updated_at, checkout_at,
    country_code, region, city, latitude, longitude, source_type, source_name, landing_type)
  values (
    p_sesion, v_tienda, left(d ->> 'ruta', 512), left(d ->> 'referente', 255), v_utm,
    case when d ->> 'dispositivo' in ('mobile', 'tablet', 'desktop') then d ->> 'dispositivo' else 'other' end,
    v_vista::int, (p_tipo = 'product_viewed')::int,
    p_tipo in ('cart_viewed', 'checkout_started') or coalesce(v_articulos, 0) > 0, p_tipo = 'checkout_started',
    coalesce(v_articulos, 0), case when p_tipo = 'cart_updated' then now() end,
    case when p_tipo = 'checkout_started' then now() end,
    v_pais, case when v_pais is not null then left(u ->> 'region', 100) end,
    case when v_pais is not null then left(u ->> 'ciudad', 100) end, v_lat, v_lon,
    case when d ->> 'fuente_tipo' in ('search', 'social', 'email', 'referral', 'paid') then d ->> 'fuente_tipo' else 'direct' end,
    left(d ->> 'fuente_nombre', 100),
    case when d ->> 'tipo_pagina' in ('home', 'product', 'collection', 'search', 'cart', 'page') then d ->> 'tipo_pagina' else 'other' end)
  on conflict (id) do nothing;
  return 'ok';
end $$;

-- Vista en tiempo real ------------------------------------------------------------------
-- Ventanas (las de la referencia): visitantes en los últimos 5 minutos; comportamiento en
-- los últimos 10; ventas, sesiones y pedidos desde la medianoche de la tienda.
create or replace function public.en_vivo_panel(p_tienda uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_zona text;
  v_hoy timestamptz;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  select timezone into v_zona from public.stores where id = p_tienda;
  v_hoy := date_trunc('day', now() at time zone v_zona) at time zone v_zona;

  return jsonb_build_object(
    'zona', v_zona,
    'ahora', now(),
    'visitantes', (select count(*) from public.storefront_sessions
                   where store_id = p_tienda and last_seen_at > now() - interval '5 minutes'),
    'hoy', privado.cifras_periodo(p_tienda, v_hoy, now() + interval '1 second'),
    'comportamiento', (
      select jsonb_build_object(
        'carritos_activos', count(*) filter (where cart_items > 0 and not reached_checkout and order_id is null),
        'en_el_pago', count(*) filter (where reached_checkout and order_id is null),
        'compras', count(*) filter (where order_id is not null))
      from public.storefront_sessions
      where store_id = p_tienda and last_seen_at > now() - interval '10 minutes'),
    -- Puntos del mapa: visitantes de los últimos 5 minutos agrupados por coordenada.
    'puntos', coalesce((
      select jsonb_agg(jsonb_build_object('lat', latitude, 'lon', longitude, 'ciudad', city, 'pais', country_code, 'n', n) order by n desc)
      from (
        select latitude, longitude, max(city) as city, max(country_code) as country_code, count(*) as n
        from public.storefront_sessions
        where store_id = p_tienda and last_seen_at > now() - interval '5 minutes' and latitude is not null
        group by latitude, longitude
      ) p), '[]'::jsonb),
    'ubicaciones', coalesce((
      select jsonb_agg(jsonb_build_object('pais', country_code, 'region', region, 'ciudad', city, 'n', n) order by n desc)
      from (
        select country_code, region, city, count(*) as n
        from public.storefront_sessions
        where store_id = p_tienda and started_at >= v_hoy
        group by country_code, region, city
        order by n desc
        limit 8
      ) l), '[]'::jsonb),
    'fuentes', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', source_type, 'n', n) order by n desc)
      from (select source_type, count(*) as n from public.storefront_sessions
            where store_id = p_tienda and started_at >= v_hoy group by source_type) f), '[]'::jsonb),
    -- Últimas sesiones activas, para la lista en directo (sin nada que identifique a nadie).
    'sesiones', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.last_seen_at desc)
      from (
        select id, started_at, last_seen_at, landing_path, landing_type, source_type, source_name,
          device, country_code, city, page_views, product_views, cart_items, reached_checkout,
          order_id is not null as compro
        from public.storefront_sessions
        where store_id = p_tienda and last_seen_at > now() - interval '30 minutes'
        order by last_seen_at desc
        limit 25
      ) x), '[]'::jsonb)
  );
end $$;

-- Permisos ------------------------------------------------------------------------------

revoke all on table public.storefront_sessions from anon, authenticated;
grant select (id, store_id, started_at, last_seen_at, landing_path, referrer_host, utm, device, page_views, reached_cart,
  reached_checkout, order_id, country_code, region, city, latitude, longitude, source_type, source_name, landing_type,
  product_views, cart_items, cart_updated_at, checkout_at)
  on public.storefront_sessions to authenticated;

revoke all on function public.registrar_evento_sesion(uuid, text, jsonb), public.en_vivo_panel(uuid) from public, anon, authenticated;
grant execute on function public.registrar_evento_sesion(uuid, text, jsonb) to anon;
grant execute on function public.en_vivo_panel(uuid) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
