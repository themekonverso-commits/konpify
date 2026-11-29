-- Estadísticas · fase F · La vista en tiempo real añade los puntos de los pedidos de hoy al mapa.
-- Un pedido se sitúa donde estaba la sesión que lo hizo (ubicación aproximada, sin IP); la sesión
-- se enlaza con su pedido en el checkout (bloque 6). Sin enlace, el pedido no sale en el mapa.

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
    -- Puntos de los pedidos de hoy: la ubicación aproximada de la sesión que terminó en pedido.
    'puntos_pedidos', coalesce((
      select jsonb_agg(jsonb_build_object('lat', latitude, 'lon', longitude, 'ciudad', city, 'pais', country_code, 'n', n) order by n desc)
      from (
        select s.latitude, s.longitude, max(s.city) as city, max(s.country_code) as country_code, count(*) as n
        from public.storefront_sessions s
        join public.orders o on o.id = s.order_id
        where s.store_id = p_tienda and o.processed_at >= v_hoy and not o.test and o.cancelled_at is null and s.latitude is not null
        group by s.latitude, s.longitude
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


revoke all on function public.en_vivo_panel(uuid) from public, anon, authenticated;
grant execute on function public.en_vivo_panel(uuid) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
