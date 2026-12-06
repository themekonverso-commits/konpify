-- Carrito de la API pública: la tienda manda líneas, país, tarifa y códigos, y recibe los
-- totales con descuentos automáticos y de código, calculados por la misma función que crea
-- los pedidos (privado.calcular_pedido). No escribe nada ni reserva existencias.
--
-- Solo con una clave de lectura (rol anon con la tienda en los claims):
--   * solo productos activos u ocultos (los mismos que ve el catálogo de la API);
--   * no devuelve existencias, solo si la línea se puede vender;
--   * los códigos solo para ciertos clientes o de un uso por cliente no se pueden comprobar sin
--     saber quién compra: se devuelven como «pendientes» y se comprueban al crear el pedido.

create or replace function public.calcular_carrito_api(p_lineas jsonb, p_pais text, p_tarifa uuid, p_codigos text[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tienda uuid := privado.tienda_api();
  v_linea jsonb;
  v_calculo jsonb;
  v_lineas jsonb := '[]';
  v_rechazos jsonb := '[]';
  v_pendientes jsonb := '[]';
  v_r jsonb;
  v_tarifas jsonb;
  v_pais text := upper(nullif(btrim(p_pais), ''));
begin
  if v_tienda is null then raise exception 'Clave no válida.' using errcode = '42501'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El carrito necesita al menos un producto.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 250 then
    raise exception 'Máximo 250 líneas por carrito.' using errcode = 'P0001';
  end if;
  if cardinality(coalesce(p_codigos, '{}')) > 10 then
    raise exception 'Como máximo 10 códigos por carrito.' using errcode = 'P0001';
  end if;
  if v_pais is not null and v_pais !~ '^[A-Z]{2}$' then
    raise exception 'País no válido.' using errcode = 'P0001';
  end if;

  -- Solo lo que la API puede ver: variantes de productos activos u ocultos de esta tienda.
  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_linea) <> 'object' or (v_linea ->> 'variant_id') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Cada línea necesita variant_id y quantity.' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.product_variants pv join public.products p on p.id = pv.product_id
      where pv.id = (v_linea ->> 'variant_id')::uuid and pv.store_id = v_tienda and p.status in ('active', 'unlisted')
    ) then
      raise exception 'Uno de los productos no está a la venta.' using errcode = 'P0002';
    end if;
  end loop;

  if p_tarifa is not null and not exists (
    select 1 from public.shipping_rates where id = p_tarifa and store_id = v_tienda and active
  ) then
    raise exception 'La tarifa de envío no existe.' using errcode = 'P0002';
  end if;

  v_calculo := privado.calcular_pedido(v_tienda, p_lineas, p_tarifa, v_pais, false, false,
    coalesce(p_codigos, '{}'), null, null);

  -- Líneas sin existencias: solo si se puede vender la cantidad pedida.
  for v_linea in select * from jsonb_array_elements(v_calculo -> 'lines') loop
    v_lineas := v_lineas || ((v_linea - 'available' - 'tracks_inventory' - 'inventory_policy' - 'unit_cost_cents')
      || jsonb_build_object('available_for_sale',
        not coalesce((v_linea ->> 'tracks_inventory')::boolean, false)
        or v_linea ->> 'inventory_policy' = 'continue'
        or coalesce((v_linea ->> 'available')::int, 0) >= (v_linea ->> 'quantity')::int));
  end loop;

  -- Lo que depende de quién compra queda pendiente, no rechazado.
  for v_r in select * from jsonb_array_elements(coalesce(v_calculo -> 'discount_codes_rejected', '[]')) loop
    if v_r ->> 'reason' in ('Este código no está disponible para este cliente.',
        'Este código es de un uso por cliente: hace falta el email o el teléfono del cliente.') then
      v_pendientes := v_pendientes || jsonb_build_object('code', v_r ->> 'code',
        'reason', 'Se comprueba al pagar, con los datos del cliente.');
    else
      v_rechazos := v_rechazos || v_r;
    end if;
  end loop;

  -- Tarifas que valen para el país y el subtotal (antes de descuentos, como al crear el pedido).
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.name, 'price_cents', r.price_cents) order by r.position, r.price_cents), '[]')
    into v_tarifas
    from public.shipping_rates r
    where r.store_id = v_tienda and r.active and v_pais is not null and v_pais = any(r.country_codes)
      and (r.min_subtotal_cents is null or (v_calculo ->> 'subtotal_cents')::bigint >= r.min_subtotal_cents)
      and (r.max_subtotal_cents is null or (v_calculo ->> 'subtotal_cents')::bigint <= r.max_subtotal_cents);

  return jsonb_build_object(
    'currency', v_calculo -> 'currency',
    'taxes_included', v_calculo -> 'taxes_included',
    'lines', v_lineas,
    'subtotal_cents', v_calculo -> 'subtotal_cents',
    'discount_cents', v_calculo -> 'discount_cents',
    'product_discount_cents', v_calculo -> 'product_discount_cents',
    'order_discount_cents', v_calculo -> 'order_discount_cents',
    'shipping_discount_cents', v_calculo -> 'shipping_discount_cents',
    'discount_applications', (
      select coalesce(jsonb_agg(a - 'code_id' - 'discount_id'), '[]')
      from jsonb_array_elements(coalesce(v_calculo -> 'discount_applications', '[]')) a),
    'discount_codes', v_calculo -> 'discount_codes',
    'discount_codes_rejected', v_rechazos,
    'discount_codes_pending', v_pendientes,
    'shipping_cents', v_calculo -> 'shipping_cents',
    'shipping_title', v_calculo -> 'shipping_title',
    'shipping_rates', v_tarifas,
    'tax_cents', v_calculo -> 'tax_cents',
    'tax_lines', v_calculo -> 'tax_lines',
    'total_cents', v_calculo -> 'total_cents',
    'requires_shipping', v_calculo -> 'requires_shipping',
    'warning', v_calculo -> 'warning');
end $$;

revoke all on function public.calcular_carrito_api(jsonb, text, uuid, text[]) from public, anon, authenticated;
grant execute on function public.calcular_carrito_api(jsonb, text, uuid, text[]) to anon;
