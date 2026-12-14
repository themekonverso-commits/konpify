-- Códigos promocionales de Stripe.
--
-- Cuando Konpify no aplica ningún descuento de artículos, el pago de Stripe se abre con el campo de
-- código promocional (allow_promotion_codes). Si el cliente usa uno, Stripe cobra menos: el pago trae
-- `stripe_discount_cents` (total_details.amount_discount) y `stripe_discount_code`, y el pedido se
-- rebaja en esa cantidad antes de registrar el cobro, para que el total cuadre con lo cobrado.
-- El descuento se guarda como descuento de pedido («code», sin discount_id: el código vive en
-- Stripe, no en Konpify), repartido entre las líneas; lo que no quepa en ellas va al envío.
-- No se recalculan los impuestos (con IVA añadido como línea, Stripe también lo rebaja).

create or replace function privado.aplicar_descuento_stripe(p_pedido uuid, p_importe bigint, p_codigo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype;
  v_codigo text := nullif(left(btrim(coalesce(p_codigo, '')), 255), '');
  v_ids uuid[];
  v_netos bigint[];
  v_reparto bigint[];
  v_lineas bigint;
  v_en_lineas bigint;
  v_en_envio bigint;
  v_envio_id uuid;
  v_envio_neto bigint;
  v_app uuid;
  v_pos integer;
  i integer;
begin
  select * into o from public.orders where id = p_pedido for update;
  if o.id is null or p_importe is null or p_importe <= 0 then return; end if;

  select array_agg(id order by position), array_agg(greatest(quantity * unit_price_cents - total_discount_cents, 0) order by position)
    into v_ids, v_netos
  from public.order_line_items where order_id = o.id;
  select coalesce(sum(x), 0) into v_lineas from unnest(coalesce(v_netos, '{}')) x;
  select id, price_cents into v_envio_id, v_envio_neto from public.order_shipping_lines where order_id = o.id limit 1;
  v_envio_neto := greatest(coalesce(v_envio_neto, 0) - o.shipping_discount_cents, 0);

  v_en_lineas := least(p_importe, v_lineas);
  v_en_envio := least(p_importe - v_en_lineas, v_envio_neto);
  select coalesce(max(position) + 1, 0) into v_pos from public.order_discount_applications where order_id = o.id;

  if v_en_lineas > 0 then
    insert into public.order_discount_applications (store_id, order_id, position, discount_id, source, code, title,
      discount_class, value_type, value_bp, value_cents, allocation_method, target_type, amount_cents)
    values (o.store_id, o.id, v_pos, null, 'code', v_codigo, coalesce(v_codigo, 'Código de Stripe'),
      'order', 'fixed_amount', null, v_en_lineas, 'across', 'line_item', v_en_lineas)
    returning id into v_app;
    v_pos := v_pos + 1;
    v_reparto := privado.repartir(v_en_lineas, v_netos);
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      if v_reparto[i] > 0 then
        insert into public.order_discount_allocations (store_id, application_id, line_item_id, amount_cents)
        values (o.store_id, v_app, v_ids[i], v_reparto[i]);
        update public.order_line_items set total_discount_cents = total_discount_cents + v_reparto[i] where id = v_ids[i];
      end if;
    end loop;
  end if;
  if v_en_envio > 0 and v_envio_id is not null then
    insert into public.order_discount_applications (store_id, order_id, position, discount_id, source, code, title,
      discount_class, value_type, value_bp, value_cents, allocation_method, target_type, amount_cents)
    values (o.store_id, o.id, v_pos, null, 'code', v_codigo, coalesce(v_codigo, 'Código de Stripe'),
      'shipping', 'fixed_amount', null, v_en_envio, 'across', 'shipping_line', v_en_envio)
    returning id into v_app;
    insert into public.order_discount_allocations (store_id, application_id, shipping_line_id, amount_cents)
    values (o.store_id, v_app, v_envio_id, v_en_envio);
  end if;

  update public.orders set
    discount_cents = discount_cents + v_en_lineas + v_en_envio,
    order_discount_cents = order_discount_cents + v_en_lineas,
    shipping_discount_cents = shipping_discount_cents + v_en_envio,
    discount_codes = case when v_codigo is null or v_codigo = any(discount_codes) then discount_codes else discount_codes || v_codigo end,
    total_cents = greatest(total_cents - v_en_lineas - v_en_envio, 0)
  where id = o.id;

  perform privado.evento(o.store_id, 'order', o.id, 'discount.stripe',
    'Código promocional de Stripe' || coalesce(' «' || v_codigo || '»', '') || ': −' || privado.dinero(v_en_lineas + v_en_envio, o.currency) || '.',
    jsonb_build_object('code', v_codigo, 'amount_cents', v_en_lineas + v_en_envio), 'system');
end $$;

revoke all on function privado.aplicar_descuento_stripe(uuid, bigint, text) from public, anon, authenticated;

create or replace function privado.completar_checkout(p_checkout uuid, p_pago jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k public.checkouts%rowtype;
  v_email text;
  v_nombre text;
  v_tel text;
  v_cliente uuid;
  v_pedido uuid;
  v_envio jsonb;
  v_dir jsonb := p_pago #> '{shipping,address}';
  v_nombre_envio text;
  v_pagado bigint := (p_pago ->> 'amount_paid_cents')::bigint;
  v_total bigint;
  v_extra bigint;
begin
  select * into k from public.checkouts where id = p_checkout for update;
  if k.id is null then raise exception 'Checkout no encontrado.' using errcode = 'P0002'; end if;
  if k.status = 'completed' then return k.order_id; end if;
  if k.status = 'needs_review' then return null; end if;

  v_email := lower(coalesce(nullif(btrim(p_pago ->> 'email'), ''), k.email, nullif(btrim(k.customer ->> 'email'), '')));
  v_nombre := coalesce(nullif(btrim(k.customer ->> 'name'), ''), nullif(btrim(p_pago #>> '{shipping,name}'), ''),
    nullif(btrim(p_pago ->> 'name'), ''), '');
  -- Teléfono: el de la tienda (ya en formato internacional) y, si no, el que recogió Stripe si es válido.
  v_tel := coalesce(nullif(btrim(k.customer ->> 'phone'), ''), nullif(btrim(p_pago ->> 'phone'), ''));
  if v_tel is not null and v_tel !~ '^\+[1-9][0-9]{6,14}$' then v_tel := null; end if;

  update public.checkouts set stripe_payment_intent_id = p_pago ->> 'payment_intent', amount_paid_cents = v_pagado,
    email = coalesce(v_email, email)
  where id = k.id;

  if k.shipping_address is not null then
    v_nombre_envio := coalesce(nullif(btrim(k.shipping_address ->> 'name'), ''), v_nombre);
    v_envio := jsonb_build_object(
      'first_name', split_part(v_nombre_envio, ' ', 1),
      'last_name', nullif(btrim(substr(v_nombre_envio, length(split_part(v_nombre_envio, ' ', 1)) + 1)), ''),
      'address1', k.shipping_address ->> 'address1', 'address2', nullif(btrim(k.shipping_address ->> 'address2'), ''),
      'city', k.shipping_address ->> 'city', 'province', nullif(btrim(k.shipping_address ->> 'province'), ''),
      'zip', k.shipping_address ->> 'zip', 'country_code', upper(k.shipping_address ->> 'country'),
      'phone', coalesce(nullif(btrim(k.shipping_address ->> 'phone'), ''), v_tel));
  elsif jsonb_typeof(v_dir) = 'object' then
    v_nombre_envio := coalesce(nullif(btrim(p_pago #>> '{shipping,name}'), ''), v_nombre);
    v_envio := jsonb_build_object(
      'first_name', split_part(v_nombre_envio, ' ', 1),
      'last_name', nullif(btrim(substr(v_nombre_envio, length(split_part(v_nombre_envio, ' ', 1)) + 1)), ''),
      'address1', v_dir ->> 'line1', 'address2', v_dir ->> 'line2', 'city', v_dir ->> 'city',
      'province', v_dir ->> 'state', 'zip', v_dir ->> 'postal_code', 'country_code', upper(v_dir ->> 'country'),
      'phone', v_tel);
  end if;

  begin
    -- Cliente: por email y, si no, por teléfono. Se reutiliza rellenando solo lo que le falte, o se crea
    -- (sin consentimiento de marketing).
    if v_email is not null then
      select id into v_cliente from public.customers where store_id = k.store_id and lower(email) = v_email;
    end if;
    if v_cliente is null and v_tel is not null then
      select id into v_cliente from public.customers where store_id = k.store_id and phone = v_tel order by created_at limit 1;
    end if;
    if v_cliente is not null then
      update public.customers c set
        phone = coalesce(c.phone, v_tel),
        email = coalesce(c.email, case when v_email is not null and not exists (
          select 1 from public.customers o where o.store_id = k.store_id and lower(o.email) = v_email) then v_email end),
        first_name = case when c.first_name = '' and c.last_name = '' then left(split_part(v_nombre, ' ', 1), 100) else c.first_name end,
        last_name = case when c.first_name = '' and c.last_name = '' then
          left(coalesce(nullif(btrim(substr(v_nombre, length(split_part(v_nombre, ' ', 1)) + 1)), ''), ''), 100) else c.last_name end
      where c.id = v_cliente;
    elsif v_email is not null or v_tel is not null then
      insert into public.customers (store_id, first_name, last_name, email, phone)
      values (k.store_id, left(split_part(v_nombre, ' ', 1), 100),
        left(coalesce(nullif(btrim(substr(v_nombre, length(split_part(v_nombre, ' ', 1)) + 1)), ''), ''), 100),
        v_email, v_tel)
      returning id into v_cliente;
    end if;

    v_pedido := privado.crear_pedido(k.store_id, k.lines, k.shipping_rate_id, v_cliente, v_email,
      v_tel, v_envio, null, false, 'stripe', 'web', k.note, '{}', k.custom_attributes,
      'stripe', k.mode = 'test', k.discount_codes);
    update public.orders set checkout_id = k.id where id = v_pedido;
    -- Código promocional escrito en la página de pago de Stripe: lo que Stripe descontó de más sobre
    -- el cupón que puso Konpify se apunta en el pedido antes de registrar el cobro.
    v_extra := coalesce((p_pago ->> 'stripe_discount_cents')::bigint, 0)
      - greatest(coalesce((k.calculation ->> 'discount_cents')::bigint, 0) - coalesce((k.calculation ->> 'shipping_discount_cents')::bigint, 0), 0);
    if v_extra > 0 then
      perform privado.aplicar_descuento_stripe(v_pedido, v_extra, p_pago ->> 'stripe_discount_code');
    end if;
    perform privado.registrar_cobro(v_pedido, 'stripe', p_pago ->> 'payment_intent', 'stripe');

    select total_cents into v_total from public.orders where id = v_pedido;
    if v_pagado is not null and v_pagado <> v_total then
      perform privado.evento(k.store_id, 'order', v_pedido, 'payment.mismatch',
        'El cliente pagó ' || privado.dinero(v_pagado, k.currency) || ' y el pedido suma ' || privado.dinero(v_total, k.currency) ||
        ': cambió un precio o un descuento mientras pagaba. Revisa el pedido.',
        jsonb_build_object('paid_cents', v_pagado, 'total_cents', v_total), 'system', true);
    end if;

    update public.checkouts set status = 'completed', order_id = v_pedido, completed_at = now(), error = null where id = k.id;
    if k.storefront_session_id is not null then
      update public.storefront_sessions set order_id = v_pedido
      where id = k.storefront_session_id and store_id = k.store_id and order_id is null;
    end if;
    return v_pedido;
  exception when others then
    -- Pagado pero sin pedido (p. ej. se agotó un producto o un código mientras pagaba).
    update public.checkouts set status = 'needs_review', error = left(sqlerrm, 500) where id = k.id;
    return null;
  end;
end $$;

revoke all on function privado.completar_checkout(uuid, jsonb) from public, anon, authenticated;
