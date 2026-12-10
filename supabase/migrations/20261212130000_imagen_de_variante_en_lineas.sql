-- La imagen de cada línea (checkout de Stripe, pedidos, API de carrito) es la de su variante
-- (product_variants.media_id) y, si la variante no tiene, la primera del producto. Antes siempre
-- era la primera del producto, así que en Stripe todas las frutas salían con la misma bandeja.
-- Misma función, misma firma y mismos permisos: solo cambia el cálculo de `imagen`.

create or replace function privado.calcular_pedido(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_pais text, p_exento boolean default false, p_estricto boolean default true,
  p_codigos text[] default '{}', p_cliente uuid default null, p_clave text default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_aviso text;
  s public.stores%rowtype;
  v_linea jsonb;
  v record;
  v_lineas jsonb := '[]';
  v_subtotal bigint := 0;
  v_gravable bigint := 0;
  v_requiere_envio boolean := false;
  v_envio bigint := 0;
  v_titulo_envio text;
  t public.shipping_rates%rowtype;
  imp public.tax_rates%rowtype;
  v_base bigint;
  v_impuesto bigint := 0;
  v_total bigint;
  v_desc jsonb;
  v_desc_linea bigint;
  i integer;
begin
  select * into s from public.stores where id = p_tienda;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El pedido necesita al menos un producto.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 250 then
    raise exception 'Máximo 250 líneas por pedido.' using errcode = 'P0001';
  end if;

  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    if coalesce((v_linea ->> 'quantity')::int, 0) not between 1 and 10000 then
      raise exception 'Cantidad no válida.' using errcode = 'P0001';
    end if;
    select pv.id, pv.title as variante, pv.sku, pv.price_cents, pv.taxable, pv.requires_shipping, pv.inventory_policy,
           p.id as producto, p.title, p.vendor, p.status, p.tracks_inventory,
           coalesce(
             (select m.url from public.media m where m.id = pv.media_id and m.store_id = p_tienda),
             (select m.url from public.product_media pm join public.media m on m.id = pm.media_id
               where pm.product_id = p.id order by pm.position limit 1)) as imagen,
           coalesce((select sum(l.available) from public.inventory_levels l where l.variant_id = pv.id), 0) as disponible
      into v
      from public.product_variants pv join public.products p on p.id = pv.product_id
      where pv.id = (v_linea ->> 'variant_id')::uuid and pv.store_id = p_tienda;
    if v.id is null then
      raise exception 'Uno de los productos ya no existe.' using errcode = 'P0002';
    end if;
    if v.status = 'archived' then
      raise exception '«%» está archivado y no se puede vender.', v.title using errcode = 'P0001';
    end if;

    v_subtotal := v_subtotal + v.price_cents * (v_linea ->> 'quantity')::int;
    v_requiere_envio := v_requiere_envio or v.requires_shipping;
    v_lineas := v_lineas || jsonb_build_object(
      'variant_id', v.id, 'product_id', v.producto, 'title', v.title,
      'variant_title', nullif(v.variante, 'Default Title'), 'sku', v.sku, 'vendor', v.vendor, 'image_url', v.imagen,
      'quantity', (v_linea ->> 'quantity')::int, 'unit_price_cents', v.price_cents,
      'taxable', v.taxable, 'requires_shipping', v.requires_shipping,
      'tracks_inventory', v.tracks_inventory, 'inventory_policy', v.inventory_policy, 'available', v.disponible);
  end loop;

  if v_requiere_envio then
    if p_tarifa is not null then
      select * into t from public.shipping_rates where id = p_tarifa and store_id = p_tienda and active;
    end if;
    v_aviso := case
      when p_tarifa is null then 'Elige una tarifa de envío.'
      when t.id is null then 'La tarifa de envío no existe.'
      when p_pais is null or not (p_pais = any(t.country_codes)) then 'La tarifa «' || t.name || '» no envía a ese país.'
      when (t.min_subtotal_cents is not null and v_subtotal < t.min_subtotal_cents)
        or (t.max_subtotal_cents is not null and v_subtotal > t.max_subtotal_cents)
        then 'La tarifa «' || t.name || '» no se aplica a este importe.'
    end;
    if v_aviso is not null and p_estricto then
      raise exception '%', v_aviso using errcode = 'P0001';
    end if;
    if v_aviso is null then
      v_envio := t.price_cents;
      v_titulo_envio := t.name;
    end if;
  end if;

  -- Descuentos (producto → pedido → envío). Cada línea lleva su parte en `discount_cents`.
  v_desc := privado.calcular_descuentos(p_tienda, v_lineas, v_envio, p_pais, v_requiere_envio and v_aviso is null,
    p_codigos, p_cliente, p_clave);
  for i in 0..jsonb_array_length(v_lineas) - 1 loop
    v_desc_linea := coalesce((v_desc -> 'line_discounts' ->> i)::bigint, 0);
    v_lineas := jsonb_set(v_lineas, array[i::text, 'discount_cents'], to_jsonb(v_desc_linea));
    if (v_lineas -> i ->> 'taxable')::boolean then
      v_gravable := v_gravable + (v_lineas -> i ->> 'unit_price_cents')::bigint * (v_lineas -> i ->> 'quantity')::int - v_desc_linea;
    end if;
  end loop;

  -- Impuestos por el país de envío. Redondeo al céntimo, una vez sobre la base total.
  if p_pais is not null and not p_exento then
    select * into imp from public.tax_rates where store_id = p_tienda and country_code = p_pais;
    if imp.id is not null then
      v_base := v_gravable + case when imp.applies_to_shipping then v_envio - (v_desc ->> 'shipping_cents')::bigint else 0 end;
      v_impuesto := case when s.taxes_included
        then round(v_base * imp.rate / (1 + imp.rate))::bigint
        else round(v_base * imp.rate)::bigint end;
    end if;
  end if;

  v_total := v_subtotal - (v_desc ->> 'product_cents')::bigint - (v_desc ->> 'order_cents')::bigint
    + v_envio - (v_desc ->> 'shipping_cents')::bigint
    + case when s.taxes_included then 0 else v_impuesto end;

  return jsonb_build_object(
    'currency', s.currency, 'taxes_included', s.taxes_included,
    'lines', v_lineas, 'subtotal_cents', v_subtotal,
    'shipping_cents', v_envio, 'shipping_title', v_titulo_envio, 'shipping_rate_id', p_tarifa,
    'tax_cents', v_impuesto,
    'tax_lines', case when v_impuesto > 0 then jsonb_build_array(jsonb_build_object(
      'title', imp.name, 'rate', imp.rate, 'amount_cents', v_impuesto)) else '[]'::jsonb end,
    'discount_cents', (v_desc ->> 'total_cents')::bigint,
    'product_discount_cents', (v_desc ->> 'product_cents')::bigint,
    'order_discount_cents', (v_desc ->> 'order_cents')::bigint,
    'shipping_discount_cents', (v_desc ->> 'shipping_cents')::bigint,
    'discount_applications', v_desc -> 'applications',
    'discount_codes', v_desc -> 'codes',
    'discount_codes_rejected', v_desc -> 'rejected',
    'total_cents', v_total,
    'requires_shipping', v_requiere_envio,
    'warning', v_aviso);
end $$;
