-- Bloque 7 · Pedidos, cobros, preparación, reembolsos y cronología.
--
-- Toda la aritmética vive aquí. El pedido es una foto inmutable: las líneas copian
-- título, SKU y precio; las direcciones se copian como jsonb. Los pedidos solo se
-- crean y cambian con funciones (sin INSERT/UPDATE directos desde el panel), que
-- registran cada paso en la cronología (`events`).
-- El checkout de Stripe (bloque 6) reutilizará privado.crear_pedido().

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  number integer not null,
  name text not null,
  customer_id uuid,
  email text,
  phone text,
  customer_locale text not null default 'es-ES',
  shipping_address jsonb,
  billing_address jsonb,
  currency text not null,
  subtotal_cents bigint not null check (subtotal_cents >= 0),
  shipping_cents bigint not null default 0 check (shipping_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  total_received_cents bigint not null default 0 check (total_received_cents >= 0),
  total_refunded_cents bigint not null default 0 check (total_refunded_cents >= 0),
  taxes_included boolean not null,
  tax_lines jsonb not null default '[]',
  financial_status text not null default 'pending'
    check (financial_status in ('pending', 'authorized', 'paid', 'partially_paid', 'partially_refunded', 'refunded', 'voided', 'expired')),
  fulfillment_status text not null default 'unfulfilled'
    check (fulfillment_status in ('unfulfilled', 'partially_fulfilled', 'fulfilled', 'restocked')),
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason in ('customer', 'declined', 'fraud', 'inventory', 'other', 'staff')),
  closed_at timestamptz,
  note text not null default '' check (char_length(note) <= 5000),
  tags text[] not null default '{}' check (cardinality(tags) <= 250),
  custom_attributes jsonb not null default '[]',
  source_name text not null default 'admin' check (source_name in ('admin', 'web', 'api', 'draft')),
  landing_site text,
  referring_site text,
  utm jsonb,
  checkout_id uuid,
  test boolean not null default false,
  processed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, number),
  foreign key (customer_id, store_id) references public.customers (id, store_id) on delete set null (customer_id),
  check (total_refunded_cents <= total_received_cents)
);

create index orders_store_fecha_idx on public.orders (store_id, processed_at desc);
create index orders_cliente_idx on public.orders (customer_id);

create trigger orders_updated_at before update on public.orders
  for each row execute function privado.tocar_updated_at();

create table public.order_line_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  variant_id uuid,
  title text not null,
  variant_title text,
  sku text,
  vendor text not null default '',
  image_url text,
  quantity integer not null check (quantity between 1 and 10000),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  taxable boolean not null default true,
  requires_shipping boolean not null default true,
  tracks_inventory boolean not null default false,
  fulfilled_quantity integer not null default 0 check (fulfilled_quantity >= 0),
  restocked_quantity integer not null default 0 check (restocked_quantity >= 0),
  properties jsonb not null default '[]',
  position integer not null default 0,
  unique (id, store_id),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade,
  -- Sin cascada: si se borra el producto, la línea conserva su copia.
  foreign key (product_id) references public.products (id) on delete set null,
  foreign key (variant_id) references public.product_variants (id) on delete set null,
  check (fulfilled_quantity + restocked_quantity <= quantity)
);

create index order_line_items_pedido_idx on public.order_line_items (order_id, position);

create table public.order_shipping_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  title text not null,
  price_cents bigint not null check (price_cents >= 0),
  shipping_rate_id uuid,
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

create table public.order_transactions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  kind text not null check (kind in ('authorization', 'capture', 'sale', 'refund', 'void')),
  status text not null check (status in ('pending', 'success', 'failure', 'error')),
  gateway text not null check (gateway in ('manual', 'stripe')),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null,
  stripe_payment_intent_id text,
  stripe_charge_id text,
  stripe_refund_id text,
  error_code text,
  parent_transaction_id uuid references public.order_transactions (id),
  test boolean not null default false,
  actor_id uuid,
  processed_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

create index order_transactions_pedido_idx on public.order_transactions (order_id, processed_at);

create table public.fulfillments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  status text not null default 'success' check (status in ('success', 'cancelled')),
  tracking_company text check (char_length(tracking_company) <= 120),
  tracking_number text check (char_length(tracking_number) <= 120),
  tracking_url text check (tracking_url is null or (tracking_url ~ '^https?://' and char_length(tracking_url) <= 2048)),
  created_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

create table public.fulfillment_line_items (
  store_id uuid not null,
  fulfillment_id uuid not null,
  order_line_item_id uuid not null,
  quantity integer not null check (quantity > 0),
  primary key (fulfillment_id, order_line_item_id),
  foreign key (fulfillment_id, store_id) references public.fulfillments (id, store_id) on delete cascade,
  foreign key (order_line_item_id, store_id) references public.order_line_items (id, store_id) on delete cascade
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  amount_cents bigint not null check (amount_cents >= 0),
  restock boolean not null default false,
  note text not null default '' check (char_length(note) <= 1000),
  actor_id uuid,
  stripe_refund_id text,
  processed_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

-- Cronología (pedidos y clientes) -----------------------------------------------------------

create table public.events (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  subject_type text not null check (subject_type in ('order', 'customer', 'product', 'collection')),
  subject_id uuid not null,
  kind text not null check (char_length(kind) <= 60),
  message text not null check (char_length(message) <= 2000),
  data jsonb not null default '{}',
  author_type text not null check (author_type in ('staff', 'system', 'customer', 'stripe', 'api')),
  author_id uuid,
  is_comment boolean not null default false,
  critical boolean not null default false,
  created_at timestamptz not null default now()
);

create index events_sujeto_idx on public.events (subject_type, subject_id, created_at desc);

create or replace function privado.evento(
  p_tienda uuid, p_tipo text, p_sujeto uuid, p_clase text, p_mensaje text,
  p_datos jsonb default '{}', p_autor text default 'staff', p_critico boolean default false
) returns void language sql security definer set search_path = '' as $$
  insert into public.events (store_id, subject_type, subject_id, kind, message, data, author_type, author_id, critical)
  values (p_tienda, p_tipo, p_sujeto, p_clase, p_mensaje, p_datos, p_autor,
          case when p_autor = 'staff' then (select auth.uid()) end, p_critico)
$$;

-- Dinero ------------------------------------------------------------------------------------

create or replace function privado.dinero(p_centimos bigint, p_moneda text)
returns text language sql immutable set search_path = '' as $$
  select to_char(p_centimos / 100.0, 'FM999G999G990D00') || ' ' || p_moneda
$$;

-- Presupuesto: totales de un pedido a partir de líneas [{variant_id, quantity}], la tarifa
-- de envío y el país. No escribe nada. Lo usan la vista previa del panel y crear_pedido().
create or replace function privado.calcular_pedido(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_pais text, p_exento boolean default false, p_estricto boolean default true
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
           (select m.url from public.product_media pm join public.media m on m.id = pm.media_id
             where pm.product_id = p.id order by pm.position limit 1) as imagen,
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
    if v.taxable then v_gravable := v_gravable + v.price_cents * (v_linea ->> 'quantity')::int; end if;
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

  -- Impuestos por el país de envío. Redondeo al céntimo, una vez sobre la base total.
  if p_pais is not null and not p_exento then
    select * into imp from public.tax_rates where store_id = p_tienda and country_code = p_pais;
    if imp.id is not null then
      v_base := v_gravable + case when imp.applies_to_shipping then v_envio else 0 end;
      v_impuesto := case when s.taxes_included
        then round(v_base * imp.rate / (1 + imp.rate))::bigint
        else round(v_base * imp.rate)::bigint end;
    end if;
  end if;

  v_total := v_subtotal + v_envio + case when s.taxes_included then 0 else v_impuesto end;

  return jsonb_build_object(
    'currency', s.currency, 'taxes_included', s.taxes_included,
    'lines', v_lineas, 'subtotal_cents', v_subtotal,
    'shipping_cents', v_envio, 'shipping_title', v_titulo_envio, 'shipping_rate_id', p_tarifa,
    'tax_cents', v_impuesto,
    'tax_lines', case when v_impuesto > 0 then jsonb_build_array(jsonb_build_object(
      'title', imp.name, 'rate', imp.rate, 'amount_cents', v_impuesto)) else '[]'::jsonb end,
    'total_cents', v_total,
    'requires_shipping', v_requiere_envio,
    'warning', v_aviso);
end $$;

-- Cifras del cliente: pedidos válidos (no de prueba, no anulados) e importe neto cobrado.
create or replace function privado.recalcular_cliente(p_cliente uuid)
returns void language sql security definer set search_path = '' as $$
  update public.customers c set
    orders_count = coalesce(x.n, 0),
    amount_spent_cents = coalesce(x.gastado, 0),
    last_order_at = x.ultimo
  from (
    select count(*) filter (where o.financial_status not in ('voided', 'expired'))::int as n,
           sum(o.total_received_cents - o.total_refunded_cents) as gastado,
           max(o.processed_at) as ultimo
    from public.orders o where o.customer_id = p_cliente and not o.test
  ) x
  where c.id = p_cliente
$$;

-- Movimiento de existencias por pedido (salida o reposición), en la ubicación principal.
create or replace function privado.mover_existencias(p_tienda uuid, p_variante uuid, p_delta integer, p_motivo text, p_pedido uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_ubicacion uuid;
begin
  if p_variante is null or p_delta = 0 then return; end if;
  select id into v_ubicacion from public.inventory_locations where store_id = p_tienda order by created_at limit 1;
  insert into public.inventory_levels (store_id, variant_id, location_id, available)
  values (p_tienda, p_variante, v_ubicacion, p_delta)
  on conflict (variant_id, location_id) do update set available = public.inventory_levels.available + p_delta, updated_at = now();
  insert into public.inventory_adjustments (store_id, variant_id, location_id, delta, reason, order_id, actor_id)
  values (p_tienda, p_variante, v_ubicacion, p_delta, p_motivo, p_pedido, (select auth.uid()));
end $$;

-- Crear pedido -----------------------------------------------------------------------------

create or replace function privado.crear_pedido(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_cliente uuid, p_email text, p_telefono text,
  p_envio jsonb, p_facturacion jsonb, p_pagado boolean, p_pasarela text, p_origen text,
  p_nota text default '', p_etiquetas text[] default '{}', p_atributos jsonb default '[]',
  p_autor text default 'staff', p_prueba boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.stores%rowtype;
  c public.customers%rowtype;
  v_calculo jsonb;
  v_linea jsonb;
  v_numero integer;
  v_pedido uuid;
  v_pais text := upper(p_envio ->> 'country_code');
  v_pos integer := 0;
begin
  -- Bloquea la tienda: numeración sin huecos ni duplicados aunque lleguen dos pedidos a la vez.
  select * into s from public.stores where id = p_tienda for update;
  if p_cliente is not null then
    select * into c from public.customers where id = p_cliente and store_id = p_tienda;
    if c.id is null then raise exception 'Cliente no encontrado.' using errcode = 'P0002'; end if;
  end if;

  v_calculo := privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, v_pais, coalesce(c.tax_exempt, false));
  if (v_calculo ->> 'requires_shipping')::boolean and (p_envio is null or p_envio ->> 'address1' is null) then
    raise exception 'El pedido necesita una dirección de envío.' using errcode = 'P0001';
  end if;

  -- Existencias: con política «deny», no se vende lo que no hay. Bloqueo por variante.
  for v_linea in select * from jsonb_array_elements(v_calculo -> 'lines') loop
    if (v_linea ->> 'tracks_inventory')::boolean and v_linea ->> 'inventory_policy' = 'deny' then
      perform 1 from public.inventory_levels where variant_id = (v_linea ->> 'variant_id')::uuid for update;
      if coalesce((select sum(available) from public.inventory_levels where variant_id = (v_linea ->> 'variant_id')::uuid), 0)
         < (v_linea ->> 'quantity')::int then
        raise exception 'No hay existencias suficientes de «%».',
          v_linea ->> 'title' || coalesce(' · ' || (v_linea ->> 'variant_title'), '') using errcode = 'P0001';
      end if;
    end if;
  end loop;

  update public.stores set next_order_number = next_order_number + 1 where id = p_tienda
    returning next_order_number - 1 into v_numero;

  insert into public.orders (store_id, number, name, customer_id, email, phone, customer_locale, shipping_address, billing_address,
    currency, subtotal_cents, shipping_cents, tax_cents, total_cents, taxes_included, tax_lines,
    note, tags, custom_attributes, source_name, test)
  values (p_tienda, v_numero, s.order_prefix || v_numero, p_cliente,
    coalesce(nullif(btrim(p_email), ''), c.email), coalesce(nullif(btrim(p_telefono), ''), c.phone), coalesce(c.locale, s.locale),
    p_envio, coalesce(p_facturacion, p_envio),
    v_calculo ->> 'currency', (v_calculo ->> 'subtotal_cents')::bigint, (v_calculo ->> 'shipping_cents')::bigint,
    (v_calculo ->> 'tax_cents')::bigint, (v_calculo ->> 'total_cents')::bigint, (v_calculo ->> 'taxes_included')::boolean,
    v_calculo -> 'tax_lines', coalesce(p_nota, ''), coalesce(p_etiquetas, '{}'), coalesce(p_atributos, '[]'), p_origen, p_prueba)
  returning id into v_pedido;

  for v_linea in select * from jsonb_array_elements(v_calculo -> 'lines') loop
    insert into public.order_line_items (store_id, order_id, product_id, variant_id, title, variant_title, sku, vendor, image_url,
      quantity, unit_price_cents, taxable, requires_shipping, tracks_inventory, position)
    values (p_tienda, v_pedido, (v_linea ->> 'product_id')::uuid, (v_linea ->> 'variant_id')::uuid, v_linea ->> 'title',
      v_linea ->> 'variant_title', v_linea ->> 'sku', coalesce(v_linea ->> 'vendor', ''), v_linea ->> 'image_url',
      (v_linea ->> 'quantity')::int, (v_linea ->> 'unit_price_cents')::bigint, (v_linea ->> 'taxable')::boolean,
      (v_linea ->> 'requires_shipping')::boolean, (v_linea ->> 'tracks_inventory')::boolean, v_pos);
    v_pos := v_pos + 1;
    if (v_linea ->> 'tracks_inventory')::boolean then
      perform privado.mover_existencias(p_tienda, (v_linea ->> 'variant_id')::uuid, -(v_linea ->> 'quantity')::int, 'order', v_pedido);
    end if;
  end loop;

  if (v_calculo ->> 'shipping_cents')::bigint > 0 or v_calculo ->> 'shipping_title' is not null then
    insert into public.order_shipping_lines (store_id, order_id, title, price_cents, shipping_rate_id)
    values (p_tienda, v_pedido, v_calculo ->> 'shipping_title', (v_calculo ->> 'shipping_cents')::bigint, p_tarifa);
  end if;

  perform privado.evento(p_tienda, 'order', v_pedido, 'order.placed',
    case p_origen when 'admin' then 'Pedido creado desde el panel.' else 'Pedido realizado en la tienda.' end,
    jsonb_build_object('total_cents', v_calculo -> 'total_cents'), p_autor);

  if p_pagado then
    perform privado.registrar_cobro(v_pedido, coalesce(p_pasarela, 'manual'), null, p_autor);
  end if;
  if p_cliente is not null then perform privado.recalcular_cliente(p_cliente); end if;
  return v_pedido;
end $$;

-- Cobro (manual o, en el bloque 6, desde Stripe) ---------------------------------------------

create or replace function privado.registrar_cobro(p_pedido uuid, p_pasarela text, p_payment_intent text, p_autor text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_pedido for update;
  if o.financial_status <> 'pending' then
    raise exception 'El pedido ya no está pendiente de pago.' using errcode = 'P0001';
  end if;
  if o.cancelled_at is not null then
    raise exception 'El pedido está cancelado.' using errcode = 'P0001';
  end if;
  insert into public.order_transactions (store_id, order_id, kind, status, gateway, amount_cents, currency,
    stripe_payment_intent_id, test, actor_id)
  values (o.store_id, o.id, 'sale', 'success', p_pasarela, o.total_cents, o.currency, p_payment_intent, o.test,
    case when p_autor = 'staff' then (select auth.uid()) end);
  update public.orders set financial_status = 'paid', total_received_cents = o.total_cents where id = o.id;
  perform privado.evento(o.store_id, 'order', o.id, 'payment.captured',
    case p_pasarela when 'manual' then 'Pago de ' || privado.dinero(o.total_cents, o.currency) || ' marcado como recibido (manual).'
      else 'Pago de ' || privado.dinero(o.total_cents, o.currency) || ' recibido con Stripe.' end,
    jsonb_build_object('amount_cents', o.total_cents, 'gateway', p_pasarela), p_autor);
  if o.customer_id is not null then perform privado.recalcular_cliente(o.customer_id); end if;
end $$;

-- Funciones del panel (comprueban pertenencia y delegan) --------------------------------------

create or replace function public.presupuesto_pedido(p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_pais text, p_cliente uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  -- Vista previa: sin tarifa válida aún, devuelve el total sin envío y el aviso en `warning`.
  return privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, upper(p_pais),
    coalesce((select tax_exempt from public.customers where id = p_cliente and store_id = p_tienda), false), false);
end $$;

create or replace function public.crear_pedido_manual(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_cliente uuid, p_email text, p_telefono text,
  p_envio jsonb, p_pagado boolean, p_nota text, p_etiquetas text[]
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_cliente is null and nullif(btrim(p_email), '') is null and nullif(btrim(p_telefono), '') is null then
    raise exception 'El pedido necesita un cliente, un email o un teléfono.' using errcode = 'P0001';
  end if;
  return privado.crear_pedido(p_tienda, p_lineas, p_tarifa, p_cliente, p_email, p_telefono, p_envio, null,
    p_pagado, 'manual', 'admin', p_nota, p_etiquetas);
end $$;

create or replace function privado.pedido_del_miembro(p_pedido uuid)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_pedido for update;
  if o.id is null or not privado.es_miembro(o.store_id) then
    raise exception 'Pedido no encontrado.' using errcode = 'P0002';
  end if;
  return o;
end $$;

create or replace function public.marcar_pedido_pagado(p_pedido uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform privado.pedido_del_miembro(p_pedido);
  perform privado.registrar_cobro(p_pedido, 'manual', null, 'staff');
end $$;

create or replace function public.preparar_pedido(p_pedido uuid, p_empresa text, p_numero text, p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype := privado.pedido_del_miembro(p_pedido);
  v_preparacion uuid;
  l record;
  v_unidades integer := 0;
begin
  if o.cancelled_at is not null then raise exception 'El pedido está cancelado.' using errcode = 'P0001'; end if;
  if o.fulfillment_status = 'fulfilled' then raise exception 'El pedido ya está preparado.' using errcode = 'P0001'; end if;

  insert into public.fulfillments (store_id, order_id, tracking_company, tracking_number, tracking_url)
  values (o.store_id, o.id, nullif(btrim(p_empresa), ''), nullif(btrim(p_numero), ''), nullif(btrim(p_url), ''))
  returning id into v_preparacion;

  for l in select * from public.order_line_items where order_id = o.id
      and quantity - fulfilled_quantity - restocked_quantity > 0 loop
    insert into public.fulfillment_line_items (store_id, fulfillment_id, order_line_item_id, quantity)
    values (o.store_id, v_preparacion, l.id, l.quantity - l.fulfilled_quantity - l.restocked_quantity);
    v_unidades := v_unidades + l.quantity - l.fulfilled_quantity - l.restocked_quantity;
    update public.order_line_items set fulfilled_quantity = quantity - restocked_quantity where id = l.id;
  end loop;
  if v_unidades = 0 then raise exception 'No quedan artículos por preparar.' using errcode = 'P0001'; end if;

  update public.orders set fulfillment_status = 'fulfilled' where id = o.id;
  perform privado.evento(o.store_id, 'order', o.id, 'order.fulfilled',
    v_unidades || case when v_unidades = 1 then ' artículo preparado' else ' artículos preparados' end
      || coalesce(' · ' || nullif(btrim(p_empresa), ''), '') || coalesce(' · seguimiento ' || nullif(btrim(p_numero), ''), '') || '.',
    jsonb_build_object('fulfillment_id', v_preparacion, 'tracking_number', nullif(btrim(p_numero), '')));
end $$;

create or replace function public.reembolsar_pedido(p_pedido uuid, p_importe bigint, p_reponer boolean, p_nota text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype := privado.pedido_del_miembro(p_pedido);
  v_disponible bigint := o.total_received_cents - o.total_refunded_cents;
  l record;
begin
  if p_importe is null or p_importe < 0 or p_importe > v_disponible then
    raise exception 'El reembolso no puede superar lo cobrado pendiente de devolver (%).', privado.dinero(v_disponible, o.currency)
      using errcode = 'P0001';
  end if;
  if p_importe = 0 and not p_reponer then raise exception 'Indica un importe o repón los artículos.' using errcode = 'P0001'; end if;

  if p_importe > 0 then
    insert into public.order_transactions (store_id, order_id, kind, status, gateway, amount_cents, currency, test, actor_id)
    values (o.store_id, o.id, 'refund', 'success', 'manual', p_importe, o.currency, o.test, (select auth.uid()));
  end if;
  insert into public.refunds (store_id, order_id, amount_cents, restock, note, actor_id)
  values (o.store_id, o.id, p_importe, p_reponer, coalesce(p_nota, ''), (select auth.uid()));

  -- Reponer: vuelve al inventario lo que no se ha preparado ni repuesto aún.
  if p_reponer then
    for l in select * from public.order_line_items where order_id = o.id
        and quantity - fulfilled_quantity - restocked_quantity > 0 loop
      if l.tracks_inventory then
        perform privado.mover_existencias(o.store_id, l.variant_id, l.quantity - l.fulfilled_quantity - l.restocked_quantity, 'refund_restock', o.id);
      end if;
      update public.order_line_items set restocked_quantity = quantity - fulfilled_quantity where id = l.id;
    end loop;
  end if;

  update public.orders set
    total_refunded_cents = total_refunded_cents + p_importe,
    financial_status = case
      when total_refunded_cents + p_importe = 0 then financial_status
      when total_refunded_cents + p_importe >= total_received_cents then 'refunded'
      else 'partially_refunded' end,
    fulfillment_status = case when p_reponer and fulfillment_status = 'unfulfilled' then 'restocked' else fulfillment_status end
  where id = o.id;

  perform privado.evento(o.store_id, 'order', o.id, 'refund.created',
    case when p_importe > 0 then 'Reembolso de ' || privado.dinero(p_importe, o.currency) || ' (manual)' else 'Artículos repuestos' end
      || case when p_reponer and p_importe > 0 then ' y artículos repuestos' else '' end
      || coalesce('. Nota: ' || nullif(btrim(p_nota), ''), '') || '.',
    jsonb_build_object('amount_cents', p_importe, 'restock', p_reponer));
  if o.customer_id is not null then perform privado.recalcular_cliente(o.customer_id); end if;
end $$;

create or replace function public.cancelar_pedido(p_pedido uuid, p_motivo text, p_reponer boolean, p_reembolsar boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype := privado.pedido_del_miembro(p_pedido);
begin
  if o.cancelled_at is not null then raise exception 'El pedido ya está cancelado.' using errcode = 'P0001'; end if;
  if o.fulfillment_status = 'fulfilled' then
    raise exception 'Un pedido ya preparado no se cancela: haz un reembolso.' using errcode = 'P0001';
  end if;
  if p_motivo not in ('customer', 'declined', 'fraud', 'inventory', 'other', 'staff') then
    raise exception 'Motivo no válido.' using errcode = 'P0001';
  end if;

  if p_reembolsar and o.total_received_cents - o.total_refunded_cents > 0 then
    perform public.reembolsar_pedido(o.id, o.total_received_cents - o.total_refunded_cents, p_reponer, 'Cancelación');
  elsif p_reponer then
    perform public.reembolsar_pedido(o.id, 0, true, 'Cancelación');
  end if;

  update public.orders set cancelled_at = now(), cancel_reason = p_motivo, closed_at = now(),
    financial_status = case when financial_status = 'pending' then 'voided' else financial_status end
  where id = o.id;
  perform privado.evento(o.store_id, 'order', o.id, 'order.cancelled', 'Pedido cancelado.',
    jsonb_build_object('reason', p_motivo));
  if o.customer_id is not null then perform privado.recalcular_cliente(o.customer_id); end if;
end $$;

create or replace function public.comentar_pedido(p_pedido uuid, p_texto text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype := privado.pedido_del_miembro(p_pedido);
begin
  if char_length(btrim(coalesce(p_texto, ''))) not between 1 and 2000 then
    raise exception 'El comentario debe tener entre 1 y 2.000 caracteres.' using errcode = 'P0001';
  end if;
  insert into public.events (store_id, subject_type, subject_id, kind, message, author_type, author_id, is_comment)
  values (o.store_id, 'order', o.id, 'comment.added', btrim(p_texto), 'staff', (select auth.uid()), true);
end $$;

-- Notas y etiquetas: cambio directo permitido, con su línea en la cronología.
create or replace function privado.cronologia_notas_pedido()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.note is distinct from old.note then
    perform privado.evento(new.store_id, 'order', new.id, 'order.note_changed', 'Nota del pedido actualizada.');
  end if;
  if new.tags is distinct from old.tags then
    perform privado.evento(new.store_id, 'order', new.id, 'order.tags_changed', 'Etiquetas: ' || coalesce(nullif(array_to_string(new.tags, ', '), ''), '(ninguna)') || '.');
  end if;
  return null;
end $$;

create trigger orders_notas after update of note, tags on public.orders
  for each row execute function privado.cronologia_notas_pedido();

-- Metacampos de pedidos: el pedido tiene que existir (completa el bloque 3).
create or replace function privado.coherencia_metacampo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d public.metafield_definitions%rowtype;
  v_existe boolean;
begin
  select * into d from public.metafield_definitions where id = new.definition_id and store_id = new.store_id;
  if d.id is null then raise exception 'Definición no encontrada.' using errcode = 'P0002'; end if;
  new.owner_type := d.owner_type;
  new.namespace := d.namespace;
  new.key := d.key;
  new.type := d.type;
  v_existe := case d.owner_type
    when 'PRODUCT' then exists (select 1 from public.products where id = new.owner_id and store_id = new.store_id)
    when 'PRODUCTVARIANT' then exists (select 1 from public.product_variants where id = new.owner_id and store_id = new.store_id)
    when 'COLLECTION' then exists (select 1 from public.collections where id = new.owner_id and store_id = new.store_id)
    when 'CUSTOMER' then exists (select 1 from public.customers where id = new.owner_id and store_id = new.store_id)
    when 'ORDER' then exists (select 1 from public.orders where id = new.owner_id and store_id = new.store_id)
    else false
  end;
  if not v_existe then
    raise exception 'El recurso al que pertenece el metacampo no existe en esta tienda.' using errcode = 'P0002';
  end if;
  return new;
end $$;

create trigger orders_borrar_metacampos after delete on public.orders
  for each row execute function privado.borrar_metacampos_del_dueno('ORDER');

-- Webhooks de pedidos (carga mínima, sin datos personales).
create or replace function privado.webhook_pedido()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform privado.encolar_webhook(new.store_id, 'orders/create', jsonb_build_object('id', new.id, 'name', new.name));
  elsif new.financial_status = 'paid' and old.financial_status <> 'paid' then
    perform privado.encolar_webhook(new.store_id, 'orders/paid', jsonb_build_object('id', new.id, 'name', new.name));
  elsif new.cancelled_at is not null and old.cancelled_at is null then
    perform privado.encolar_webhook(new.store_id, 'orders/cancelled', jsonb_build_object('id', new.id, 'name', new.name));
  elsif new.fulfillment_status = 'fulfilled' and old.fulfillment_status <> 'fulfilled' then
    perform privado.encolar_webhook(new.store_id, 'orders/fulfilled', jsonb_build_object('id', new.id, 'name', new.name));
  end if;
  return null;
end $$;

create trigger orders_webhook after insert or update on public.orders
  for each row execute function privado.webhook_pedido();

-- Permisos y RLS -----------------------------------------------------------------------------

revoke all on table public.orders, public.order_line_items, public.order_shipping_lines, public.order_transactions,
  public.fulfillments, public.fulfillment_line_items, public.refunds, public.events from anon, authenticated;

grant select on table public.orders, public.order_line_items, public.order_shipping_lines, public.order_transactions,
  public.fulfillments, public.fulfillment_line_items, public.refunds, public.events to authenticated;
grant update (note, tags) on public.orders to authenticated;

do $$
declare t text;
begin
  foreach t in array array['orders', 'order_line_items', 'order_shipping_lines', 'order_transactions',
    'fulfillments', 'fulfillment_line_items', 'refunds', 'events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (privado.es_miembro(store_id))', t || '_miembros_leen', t);
  end loop;
end $$;
create policy orders_miembros_editan_notas on public.orders for update to authenticated
  using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id));

revoke all on function public.presupuesto_pedido(uuid, jsonb, uuid, text, uuid),
  public.crear_pedido_manual(uuid, jsonb, uuid, uuid, text, text, jsonb, boolean, text, text[]),
  public.marcar_pedido_pagado(uuid), public.preparar_pedido(uuid, text, text, text),
  public.reembolsar_pedido(uuid, bigint, boolean, text), public.cancelar_pedido(uuid, text, boolean, boolean),
  public.comentar_pedido(uuid, text) from public, anon;
grant execute on function public.presupuesto_pedido(uuid, jsonb, uuid, text, uuid),
  public.crear_pedido_manual(uuid, jsonb, uuid, uuid, text, text, jsonb, boolean, text, text[]),
  public.marcar_pedido_pagado(uuid), public.preparar_pedido(uuid, text, text, text),
  public.reembolsar_pedido(uuid, bigint, boolean, text), public.cancelar_pedido(uuid, text, boolean, boolean),
  public.comentar_pedido(uuid, text) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
