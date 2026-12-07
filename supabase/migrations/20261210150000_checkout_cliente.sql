-- Checkout con los datos del cliente y la dirección que ya pidió la tienda.
--
-- POST /checkouts acepta `customer` { name, phone, email? } y `shipping_address`. Si la tienda manda
-- la dirección, Stripe no la vuelve a pedir y el pedido se crea con la de la tienda. El nombre y el
-- teléfono se guardan en el pedido y en el cliente (en un cliente que ya existe solo se rellenan los
-- huecos: nunca se pisan sus datos).

alter table public.checkouts
  add column customer jsonb check (customer is null or jsonb_typeof(customer) = 'object'),
  add column shipping_address jsonb check (shipping_address is null or jsonb_typeof(shipping_address) = 'object');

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
