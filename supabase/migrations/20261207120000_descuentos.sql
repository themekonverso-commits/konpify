-- Descuentos: códigos y automáticos, con la estructura y el funcionamiento de referencia
-- descritos en docs/REFERENCIA-DESCUENTOS-SHOPIFY.md (§12 es la propuesta que se sigue aquí).
--
-- Tres ejes: método (código | automático), tipo (importe sobre productos, importe sobre el
-- pedido, compra X llévate Y, envío gratis) y clase (producto | pedido | envío).
-- Orden de cálculo: producto → pedido (sobre el subtotal ya rebajado) → envío.
-- Toda la aritmética vive aquí, en céntimos. El pedido guarda una foto inmutable de lo aplicado.

-- Tablas ------------------------------------------------------------------------------------

create table public.discounts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  method text not null check (method in ('code', 'automatic')),
  kind text not null check (kind in ('amount_products', 'amount_order', 'bxgy', 'free_shipping')),
  discount_class text not null check (discount_class in ('product', 'order', 'shipping')),
  title text not null check (char_length(btrim(title)) between 1 and 255),

  value_type text check (value_type in ('percentage', 'fixed_amount')),
  percentage_bp integer check (percentage_bp between 1 and 10000),
  amount_cents bigint check (amount_cents > 0),
  applies_on_each_item boolean not null default false,
  applies_to text not null default 'all' check (applies_to in ('all', 'products', 'collections')),

  min_subtotal_cents bigint check (min_subtotal_cents > 0),
  min_quantity integer check (min_quantity > 0),

  buys_type text check (buys_type in ('quantity', 'amount')),
  buys_quantity integer check (buys_quantity between 1 and 1000),
  buys_amount_cents bigint check (buys_amount_cents > 0),
  buys_applies_to text check (buys_applies_to in ('products', 'collections')),
  gets_quantity integer check (gets_quantity between 1 and 1000),
  gets_effect text check (gets_effect in ('free', 'percentage', 'amount_each')),
  gets_percentage_bp integer check (gets_percentage_bp between 1 and 10000),
  gets_amount_cents bigint check (gets_amount_cents > 0),
  uses_per_order_limit integer check (uses_per_order_limit between 1 and 1000),

  ship_all_countries boolean not null default true,
  ship_countries text[] not null default '{}' check (cardinality(ship_countries) <= 250),
  ship_max_rate_cents bigint check (ship_max_rate_cents >= 0),

  eligibility text not null default 'all' check (eligibility in ('all', 'customers')),
  usage_limit integer check (usage_limit > 0),
  once_per_customer boolean not null default false,

  combines_product boolean not null default false,
  combines_order boolean not null default false,
  combines_shipping boolean not null default false,

  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  usage_count integer not null default 0 check (usage_count >= 0),
  tags text[] not null default '{}' check (cardinality(tags) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  check (ends_at is null or ends_at > starts_at),
  check (not (min_subtotal_cents is not null and min_quantity is not null)),
  check (method = 'code' or (usage_limit is null and once_per_customer = false)),
  check (
    (kind = 'amount_products' and discount_class = 'product') or
    (kind = 'amount_order' and discount_class = 'order') or
    (kind = 'bxgy' and discount_class = 'product') or
    (kind = 'free_shipping' and discount_class = 'shipping')
  ),
  check (kind not in ('amount_products', 'amount_order') or
         (value_type = 'percentage' and percentage_bp is not null and amount_cents is null) or
         (value_type = 'fixed_amount' and amount_cents is not null and percentage_bp is null)),
  check (kind = 'amount_products' or applies_on_each_item = false),
  check (kind <> 'bxgy' or (
    buys_type is not null and buys_applies_to is not null and gets_quantity is not null and gets_effect is not null
    and (buys_type <> 'quantity' or buys_quantity is not null)
    and (buys_type <> 'amount' or buys_amount_cents is not null)
    and (gets_effect <> 'percentage' or gets_percentage_bp is not null)
    and (gets_effect <> 'amount_each' or gets_amount_cents is not null)))
);

create index discounts_tienda_idx on public.discounts (store_id, method, starts_at desc);
create trigger discounts_updated_at before update on public.discounts
  for each row execute function privado.tocar_updated_at();

create table public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  discount_id uuid not null,
  code text not null check (code ~ '^[A-Za-z0-9_-]{3,64}$'),
  usage_count integer not null default 0 check (usage_count >= 0),
  created_at timestamptz not null default now(),
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade
);
create unique index discount_codes_unicos on public.discount_codes (store_id, upper(code));
create index discount_codes_descuento_idx on public.discount_codes (discount_id);

create table public.discount_targets (
  id uuid primary key default gen_random_uuid(),
  discount_id uuid not null,
  store_id uuid not null,
  side text not null default 'gets' check (side in ('gets', 'buys')),
  product_id uuid references public.products (id) on delete cascade,
  variant_id uuid references public.product_variants (id) on delete cascade,
  collection_id uuid references public.collections (id) on delete cascade,
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  check (num_nonnulls(product_id, variant_id, collection_id) = 1)
);
create index discount_targets_descuento_idx on public.discount_targets (discount_id, side);

create table public.discount_customers (
  discount_id uuid not null,
  store_id uuid not null,
  customer_id uuid not null,
  primary key (discount_id, customer_id),
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  foreign key (customer_id, store_id) references public.customers (id, store_id) on delete cascade
);

create table public.discount_redemptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  discount_id uuid not null,
  code_id uuid references public.discount_codes (id) on delete set null,
  order_id uuid not null,
  customer_key text,
  amount_cents bigint not null check (amount_cents >= 0),
  created_at timestamptz not null default now(),
  unique (discount_id, order_id),
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);
create index discount_redemptions_cliente_idx on public.discount_redemptions (discount_id, customer_key);

create table public.order_discount_applications (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  position integer not null,
  discount_id uuid references public.discounts (id) on delete set null,
  source text not null check (source in ('code', 'automatic', 'manual')),
  code text,
  title text not null,
  discount_class text not null check (discount_class in ('product', 'order', 'shipping')),
  value_type text not null check (value_type in ('percentage', 'fixed_amount')),
  value_bp integer,
  value_cents bigint,
  allocation_method text not null check (allocation_method in ('across', 'each')),
  target_type text not null check (target_type in ('line_item', 'shipping_line')),
  amount_cents bigint not null check (amount_cents >= 0),
  unique (order_id, position),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

create table public.order_discount_allocations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  application_id uuid not null references public.order_discount_applications (id) on delete cascade,
  line_item_id uuid references public.order_line_items (id) on delete cascade,
  shipping_line_id uuid references public.order_shipping_lines (id) on delete cascade,
  amount_cents bigint not null check (amount_cents >= 0),
  check (num_nonnulls(line_item_id, shipping_line_id) = 1)
);
create index order_discount_allocations_aplicacion_idx on public.order_discount_allocations (application_id);

alter table public.orders
  add column discount_cents bigint not null default 0 check (discount_cents >= 0),
  add column order_discount_cents bigint not null default 0 check (order_discount_cents >= 0),
  add column shipping_discount_cents bigint not null default 0 check (shipping_discount_cents >= 0),
  add column discount_codes text[] not null default '{}';

alter table public.order_line_items
  add column total_discount_cents bigint not null default 0 check (total_discount_cents >= 0);

-- Utilidades --------------------------------------------------------------------------------

-- Estado calculado (no se guarda): programado, activo o caducado.
create or replace function privado.estado_descuento(p_inicio timestamptz, p_fin timestamptz)
returns text language sql stable set search_path = '' as $$
  select case
    when p_inicio > now() then 'scheduled'
    when p_fin is not null and p_fin <= now() then 'expired'
    else 'active' end
$$;

-- Reparte `p_importe` céntimos en proporción a `p_pesos` por el método del mayor resto:
-- la suma siempre es exacta y ninguna parte supera su peso (si p_importe <= Σ pesos).
-- Desempate: mayor resto, luego mayor peso, luego posición.
create or replace function privado.repartir(p_importe bigint, p_pesos bigint[])
returns bigint[] language plpgsql immutable set search_path = '' as $$
declare
  n integer := coalesce(array_length(p_pesos, 1), 0);
  v_total numeric := 0;
  v_res bigint[];
  v_restos numeric[];
  v_asignado bigint := 0;
  v_exacto numeric;
  i integer;
begin
  if n = 0 then return '{}'; end if;
  v_res := array_fill(0::bigint, array[n]);
  v_restos := array_fill(0::numeric, array[n]);
  for i in 1..n loop v_total := v_total + greatest(coalesce(p_pesos[i], 0), 0); end loop;
  if v_total = 0 or p_importe <= 0 then return v_res; end if;
  for i in 1..n loop
    v_exacto := least(p_importe::numeric, v_total) * greatest(coalesce(p_pesos[i], 0), 0) / v_total;
    v_res[i] := floor(v_exacto)::bigint;
    v_restos[i] := v_exacto - v_res[i];
    v_asignado := v_asignado + v_res[i];
  end loop;
  for i in
    select k::integer from unnest(v_restos, p_pesos) with ordinality as t(r, p, k)
    order by r desc, p desc, k
    limit greatest(least(p_importe, v_total::bigint) - v_asignado, 0)
  loop
    v_res[i] := v_res[i] + 1;
  end loop;
  return v_res;
end $$;

-- ¿La línea (producto/variante) entra en el lado `p_lado` del descuento?
create or replace function privado.linea_entra(p_descuento uuid, p_lado text, p_aplica text, p_producto uuid, p_variante uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_aplica, '') = 'all' or exists (
    select 1 from public.discount_targets t
    where t.discount_id = p_descuento and t.side = p_lado
      and (t.product_id = p_producto or t.variant_id = p_variante
           or (t.collection_id is not null and exists (
             select 1 from public.collection_products cp where cp.collection_id = t.collection_id and cp.product_id = p_producto))))
$$;

-- Rebaja por línea de un descuento de clase producto, calculado solo (sin los demás).
-- Devuelve un array con un importe por línea (1..n). Si no aplica, devuelve null y el motivo.
create or replace function privado.rebaja_producto(
  d public.discounts, p_lineas jsonb, out o_lineas bigint[], out o_motivo text
) language plpgsql stable security definer set search_path = '' as $$
declare
  n integer := jsonb_array_length(p_lineas);
  v_precio bigint[] := '{}';
  v_cant integer[] := '{}';
  v_bruto bigint[] := '{}';
  v_entra boolean[] := '{}';
  v_compra boolean[] := '{}';
  v_pesos bigint[] := '{}';
  v_idx integer[] := '{}';
  v_reparto bigint[];
  v_suma bigint := 0;
  v_cantidad integer := 0;
  v_libre integer[];        -- unidades aún libres por línea (BXGY)
  v_tmp integer[];
  v_rebaja_tmp bigint[];
  v_falta integer;
  v_toma integer;
  v_usos integer := 0;
  v_unidad bigint;
  i integer;
  l jsonb;
begin
  o_lineas := array_fill(0::bigint, array[n]);
  for i in 1..n loop
    l := p_lineas -> (i - 1);
    v_precio[i] := (l ->> 'unit_price_cents')::bigint;
    v_cant[i] := (l ->> 'quantity')::integer;
    v_bruto[i] := v_precio[i] * v_cant[i];
    v_entra[i] := privado.linea_entra(d.id, 'gets', d.applies_to, (l ->> 'product_id')::uuid, (l ->> 'variant_id')::uuid);
    v_compra[i] := d.kind = 'bxgy' and privado.linea_entra(d.id, 'buys', d.buys_applies_to, (l ->> 'product_id')::uuid, (l ->> 'variant_id')::uuid);
    if v_entra[i] then
      v_suma := v_suma + v_bruto[i];
      v_cantidad := v_cantidad + v_cant[i];
    end if;
  end loop;

  if d.kind = 'amount_products' then
    if v_suma = 0 then o_lineas := null; o_motivo := 'Ningún producto del pedido entra en este descuento.'; return; end if;
    if d.min_subtotal_cents is not null and v_suma < d.min_subtotal_cents then
      o_lineas := null; o_motivo := 'El pedido no llega al importe mínimo de este descuento.'; return;
    end if;
    if d.min_quantity is not null and v_cantidad < d.min_quantity then
      o_lineas := null; o_motivo := 'El pedido no llega a la cantidad mínima de este descuento.'; return;
    end if;
    if d.value_type = 'percentage' then
      for i in 1..n loop
        if v_entra[i] then o_lineas[i] := least(v_bruto[i], round(v_bruto[i]::numeric * d.percentage_bp / 10000)::bigint); end if;
      end loop;
    elsif d.applies_on_each_item then
      for i in 1..n loop
        if v_entra[i] then o_lineas[i] := least(d.amount_cents, v_precio[i]) * v_cant[i]; end if;
      end loop;
    else
      for i in 1..n loop
        if v_entra[i] then v_idx := v_idx || i; v_pesos := v_pesos || v_bruto[i]; end if;
      end loop;
      v_reparto := privado.repartir(least(d.amount_cents, v_suma), v_pesos);
      for i in 1..coalesce(array_length(v_idx, 1), 0) loop o_lineas[v_idx[i]] := v_reparto[i]; end loop;
    end if;
    return;
  end if;

  -- Compra X llévate Y. Las unidades X se toman de las más caras; las Y, de las más baratas
  -- (decisión: Shopify no lo documenta). Una misma unidad no puede ser X e Y a la vez.
  v_libre := v_cant;
  loop
    exit when d.uses_per_order_limit is not null and v_usos >= d.uses_per_order_limit;
    v_tmp := v_libre;
    if d.buys_type = 'quantity' then
      v_falta := d.buys_quantity;
      for i in select k from unnest(v_precio) with ordinality as t(p, k) order by p desc, k loop
        exit when v_falta = 0;
        if v_compra[i] and v_tmp[i] > 0 then
          v_toma := least(v_tmp[i], v_falta);
          v_tmp[i] := v_tmp[i] - v_toma;
          v_falta := v_falta - v_toma;
        end if;
      end loop;
      exit when v_falta > 0;
    else
      -- Por importe: basta con que lo comprado alcance el mínimo; se aplica una vez.
      exit when v_usos >= 1;
      v_suma := 0;
      for i in 1..n loop if v_compra[i] then v_suma := v_suma + v_bruto[i]; end if; end loop;
      exit when v_suma < d.buys_amount_cents;
    end if;

    v_falta := d.gets_quantity;
    v_rebaja_tmp := o_lineas;
    for i in select k from unnest(v_precio) with ordinality as t(p, k) order by p asc, k loop
      exit when v_falta = 0;
      if v_entra[i] and v_tmp[i] > 0 then
        v_toma := least(v_tmp[i], v_falta);
        v_unidad := case d.gets_effect
          when 'free' then v_precio[i]
          when 'percentage' then round(v_precio[i]::numeric * d.gets_percentage_bp / 10000)::bigint
          else least(d.gets_amount_cents, v_precio[i]) end;
        v_rebaja_tmp[i] := v_rebaja_tmp[i] + v_unidad * v_toma;
        v_tmp[i] := v_tmp[i] - v_toma;
        v_falta := v_falta - v_toma;
      end if;
    end loop;
    exit when v_falta > 0;
    o_lineas := v_rebaja_tmp;
    v_libre := v_tmp;
    v_usos := v_usos + 1;
  end loop;

  if v_usos = 0 then
    o_lineas := null;
    o_motivo := 'El pedido no cumple las condiciones de compra de este descuento.';
  end if;
end $$;

-- Motor -------------------------------------------------------------------------------------
-- Entrada: líneas ya resueltas por calcular_pedido (product_id, variant_id, quantity,
-- unit_price_cents), el envío elegido, los códigos escritos y el cliente.
-- Salida: aplicaciones con su reparto por línea, totales y códigos rechazados con su motivo.

create or replace function privado.calcular_descuentos(
  p_tienda uuid, p_lineas jsonb, p_envio_cents bigint, p_pais text, p_hay_envio boolean,
  p_codigos text[], p_cliente uuid, p_clave text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  n integer := jsonb_array_length(p_lineas);
  v_bruto bigint[] := '{}';
  v_cant integer[] := '{}';
  v_subtotal bigint := 0;
  v_cantidad_total integer := 0;
  d public.discounts%rowtype;
  v_codigo record;
  v_cod text;
  v_vistos text[] := '{}';
  v_ids uuid[] := '{}';
  v_codigos_prod_pedido integer := 0;
  v_codigos_envio integer := 0;
  v_rechazos jsonb := '[]';
  v_cands jsonb := '[]';
  v_cand jsonb;
  v_r record;
  v_elegidos jsonb := '[]';
  v_otro jsonb;
  v_compatible boolean;
  v_estimado bigint;
  -- Fase producto
  v_mejor bigint[];
  v_dueno integer[];
  v_lin bigint[];
  v_prod_total bigint := 0;
  -- Fase pedido
  v_neto bigint[] := '{}';
  v_base bigint := 0;
  v_restante bigint;
  v_importe bigint;
  v_reparto bigint[];
  v_linea_desc bigint[];
  v_pedido_total bigint := 0;
  v_envio_desc bigint := 0;
  v_apps jsonb := '[]';
  v_aceptados text[] := '{}';
  v_lineas_app jsonb;
  i integer;
  j integer;
  l jsonb;
  v_motivo text;
  v_estado text;
begin
  if n = 0 then
    return jsonb_build_object('applications', '[]'::jsonb, 'line_discounts', '[]'::jsonb, 'product_cents', 0,
      'order_cents', 0, 'shipping_cents', 0, 'total_cents', 0, 'codes', '[]'::jsonb, 'rejected', '[]'::jsonb);
  end if;
  for i in 1..n loop
    l := p_lineas -> (i - 1);
    v_cant[i] := (l ->> 'quantity')::integer;
    v_bruto[i] := (l ->> 'unit_price_cents')::bigint * v_cant[i];
    v_subtotal := v_subtotal + v_bruto[i];
    v_cantidad_total := v_cantidad_total + v_cant[i];
  end loop;

  -- 1. Candidatos por código, con sus rechazos.
  foreach v_cod in array coalesce(p_codigos, '{}') loop
    v_cod := upper(btrim(v_cod));
    continue when v_cod = '' or v_cod = any(v_vistos);
    v_vistos := v_vistos || v_cod;
    select c.id as code_id, c.code, c.usage_count as usos_codigo, x.* into v_codigo
      from public.discount_codes c join public.discounts x on x.id = c.discount_id
      where c.store_id = p_tienda and upper(c.code) = v_cod;
    v_motivo := null;
    if v_codigo.code_id is null then
      v_motivo := 'Este código no existe.';
    else
      v_estado := privado.estado_descuento(v_codigo.starts_at, v_codigo.ends_at);
      if v_estado = 'scheduled' then v_motivo := 'Este código todavía no está activo.';
      elsif v_estado = 'expired' then v_motivo := 'Este código ha caducado.';
      elsif v_codigo.id = any(v_ids) then v_motivo := 'Ese descuento ya está aplicado.';
      elsif v_codigo.usage_limit is not null and v_codigo.usage_count >= v_codigo.usage_limit then
        v_motivo := 'Este código ya se ha usado todas las veces permitidas.';
      elsif v_codigo.eligibility = 'customers' and (p_cliente is null or not exists (
          select 1 from public.discount_customers dc where dc.discount_id = v_codigo.id and dc.customer_id = p_cliente)) then
        v_motivo := 'Este código no está disponible para este cliente.';
      elsif v_codigo.once_per_customer and p_clave is null then
        v_motivo := 'Este código es de un uso por cliente: hace falta el email o el teléfono del cliente.';
      elsif v_codigo.once_per_customer and exists (
          select 1 from public.discount_redemptions r where r.discount_id = v_codigo.id and r.customer_key = p_clave) then
        v_motivo := 'Este cliente ya ha usado este código.';
      elsif v_codigo.discount_class = 'shipping' and v_codigos_envio >= 1 then
        v_motivo := 'Solo se puede usar un código de envío por pedido.';
      elsif v_codigo.discount_class <> 'shipping' and v_codigos_prod_pedido >= 5 then
        v_motivo := 'Como máximo 5 códigos de descuento por pedido.';
      end if;
    end if;
    if v_motivo is not null then
      v_rechazos := v_rechazos || jsonb_build_object('code', coalesce(v_codigo.code, v_cod), 'reason', v_motivo);
      continue;
    end if;
    if v_codigo.discount_class = 'shipping' then v_codigos_envio := v_codigos_envio + 1;
    else v_codigos_prod_pedido := v_codigos_prod_pedido + 1; end if;
    v_ids := v_ids || v_codigo.id;
    v_cands := v_cands || jsonb_build_object('id', v_codigo.id, 'source', 'code', 'code', v_codigo.code, 'code_id', v_codigo.code_id);
  end loop;

  -- Automáticos activos de la tienda (sin límites de uso: solo los códigos los tienen).
  for v_r in
    select x.id from public.discounts x
    where x.store_id = p_tienda and x.method = 'automatic' and privado.estado_descuento(x.starts_at, x.ends_at) = 'active'
      and (x.eligibility = 'all' or (p_cliente is not null and exists (
        select 1 from public.discount_customers dc where dc.discount_id = x.id and dc.customer_id = p_cliente)))
    order by x.created_at, x.id
  loop
    v_cands := v_cands || jsonb_build_object('id', v_r.id, 'source', 'automatic', 'code', null, 'code_id', null);
  end loop;

  -- 2. Valor estimado de cada candidato por sí solo (y descarte de los que no aplican).
  v_otro := '[]';
  for v_cand in select * from jsonb_array_elements(v_cands) loop
    select * into d from public.discounts where id = (v_cand ->> 'id')::uuid;
    v_motivo := null;
    v_lin := null;
    if d.discount_class = 'product' then
      select o_lineas, o_motivo into v_lin, v_motivo from privado.rebaja_producto(d, p_lineas);
      v_estimado := coalesce((select sum(x) from unnest(v_lin) x), 0);
    elsif d.discount_class = 'order' then
      v_estimado := case when d.value_type = 'percentage' then round(v_subtotal::numeric * d.percentage_bp / 10000)::bigint
                         else least(d.amount_cents, v_subtotal) end;
    else
      if not p_hay_envio or coalesce(p_envio_cents, 0) = 0 then v_motivo := 'Este pedido no tiene gastos de envío.';
      elsif not d.ship_all_countries and (p_pais is null or not (p_pais = any(d.ship_countries))) then
        v_motivo := 'El envío gratis no está disponible para ese país.';
      elsif d.ship_max_rate_cents is not null and p_envio_cents > d.ship_max_rate_cents then
        v_motivo := 'La tarifa de envío elegida supera el máximo de este descuento.';
      end if;
      v_estimado := coalesce(p_envio_cents, 0);
    end if;
    if v_motivo is null and v_estimado <= 0 then v_motivo := 'Este descuento no rebaja nada en este pedido.'; end if;
    if v_motivo is not null then
      if v_cand ->> 'source' = 'code' then
        v_rechazos := v_rechazos || jsonb_build_object('code', v_cand ->> 'code', 'reason', v_motivo);
      end if;
      continue;
    end if;
    v_otro := v_otro || (v_cand || jsonb_build_object(
      'class', d.discount_class, 'estimado', v_estimado, 'creado', d.created_at,
      'lineas', coalesce(to_jsonb(v_lin), 'null'::jsonb),
      'combina', jsonb_build_object('product', d.combines_product, 'order', d.combines_order, 'shipping', d.combines_shipping)));
  end loop;

  -- 3. Selección voraz por ahorro (decisión: Shopify no documenta su búsqueda del «mejor»).
  -- Desempate: código antes que automático, luego el más antiguo. Dos descuentos conviven
  -- solo si cada uno permite la clase del otro, y nunca dos de envío.
  for v_cand in
    select c from jsonb_array_elements(v_otro) c
    order by (c ->> 'estimado')::bigint desc, (c ->> 'source' = 'automatic'), (c ->> 'creado')::timestamptz, c ->> 'id'
  loop
    v_compatible := true;
    for v_r in select e from jsonb_array_elements(v_elegidos) e loop
      if not ((v_cand -> 'combina' ->> (v_r.e ->> 'class'))::boolean and (v_r.e -> 'combina' ->> (v_cand ->> 'class'))::boolean)
         or (v_cand ->> 'class' = 'shipping' and v_r.e ->> 'class' = 'shipping') then
        v_compatible := false;
        exit;
      end if;
    end loop;
    if v_compatible then
      v_elegidos := v_elegidos || v_cand;
    elsif v_cand ->> 'source' = 'code' then
      v_rechazos := v_rechazos || jsonb_build_object('code', v_cand ->> 'code',
        'reason', 'No se puede combinar con otro descuento que ya rebaja más este pedido.');
    end if;
  end loop;

  -- 4. Fase producto: como mucho una rebaja de producto por línea; gana la mayor.
  v_mejor := array_fill(0::bigint, array[n]);
  v_dueno := array_fill(0, array[n]);
  j := 0;
  for v_cand in select c from jsonb_array_elements(v_elegidos) c loop
    j := j + 1;
    continue when v_cand ->> 'class' <> 'product';
    for i in 1..n loop
      if (v_cand -> 'lineas' ->> (i - 1))::bigint > v_mejor[i] then
        v_mejor[i] := (v_cand -> 'lineas' ->> (i - 1))::bigint;
        v_dueno[i] := j;
      end if;
    end loop;
  end loop;

  j := 0;
  for v_cand in select c from jsonb_array_elements(v_elegidos) c loop
    j := j + 1;
    continue when v_cand ->> 'class' <> 'product';
    select * into d from public.discounts where id = (v_cand ->> 'id')::uuid;
    v_lineas_app := '[]';
    v_importe := 0;
    for i in 1..n loop
      if v_dueno[i] = j and v_mejor[i] > 0 then
        v_lineas_app := v_lineas_app || jsonb_build_object('index', i - 1, 'amount_cents', v_mejor[i]);
        v_importe := v_importe + v_mejor[i];
      end if;
    end loop;
    continue when v_importe = 0;
    v_prod_total := v_prod_total + v_importe;
    v_apps := v_apps || jsonb_build_object('discount_id', d.id, 'source', v_cand ->> 'source', 'code', v_cand ->> 'code',
      'code_id', v_cand ->> 'code_id', 'title', d.title, 'class', 'product',
      'value_type', case when d.kind = 'bxgy' then case d.gets_effect when 'free' then 'percentage' when 'percentage' then 'percentage' else 'fixed_amount' end else d.value_type end,
      'value_bp', case when d.kind = 'bxgy' then case d.gets_effect when 'free' then 10000 when 'percentage' then d.gets_percentage_bp end else d.percentage_bp end,
      'value_cents', case when d.kind = 'bxgy' then d.gets_amount_cents else d.amount_cents end,
      'allocation_method', case when d.kind = 'amount_products' and d.value_type = 'fixed_amount' and not d.applies_on_each_item then 'across' else 'each' end,
      'target_type', 'line_item', 'amount_cents', v_importe, 'lines', v_lineas_app);
    if v_cand ->> 'code' is not null then v_aceptados := v_aceptados || (v_cand ->> 'code'); end if;
  end loop;

  -- 5. Fase pedido, sobre el subtotal ya rebajado. Cada porcentaje sobre la misma base
  -- (no en cascada); después los importes fijos. El pedido no baja de 0.
  for i in 1..n loop
    v_neto[i] := v_bruto[i] - v_mejor[i];
    v_base := v_base + v_neto[i];
  end loop;
  v_linea_desc := v_mejor;
  v_restante := v_base;
  for v_cand in
    select c from jsonb_array_elements(v_elegidos) c
    where c ->> 'class' = 'order'
    order by (select x.value_type = 'fixed_amount' from public.discounts x where x.id = (c ->> 'id')::uuid), (c ->> 'estimado')::bigint desc
  loop
    select * into d from public.discounts where id = (v_cand ->> 'id')::uuid;
    v_motivo := case
      when d.min_subtotal_cents is not null and v_base < d.min_subtotal_cents then 'El pedido no llega al importe mínimo de este descuento.'
      when d.min_quantity is not null and v_cantidad_total < d.min_quantity then 'El pedido no llega a la cantidad mínima de este descuento.'
    end;
    v_importe := least(v_restante, case when d.value_type = 'percentage'
      then round(v_base::numeric * d.percentage_bp / 10000)::bigint else d.amount_cents end);
    if v_motivo is null and v_importe <= 0 then v_motivo := 'Este descuento no rebaja nada en este pedido.'; end if;
    if v_motivo is not null then
      if v_cand ->> 'source' = 'code' then
        v_rechazos := v_rechazos || jsonb_build_object('code', v_cand ->> 'code', 'reason', v_motivo);
      end if;
      continue;
    end if;
    v_reparto := privado.repartir(v_importe, v_neto);
    v_lineas_app := '[]';
    for i in 1..n loop
      if v_reparto[i] > 0 then
        v_lineas_app := v_lineas_app || jsonb_build_object('index', i - 1, 'amount_cents', v_reparto[i]);
        v_linea_desc[i] := v_linea_desc[i] + v_reparto[i];
        v_neto[i] := v_neto[i] - v_reparto[i];
      end if;
    end loop;
    v_restante := v_restante - v_importe;
    v_pedido_total := v_pedido_total + v_importe;
    v_apps := v_apps || jsonb_build_object('discount_id', d.id, 'source', v_cand ->> 'source', 'code', v_cand ->> 'code',
      'code_id', v_cand ->> 'code_id', 'title', d.title, 'class', 'order', 'value_type', d.value_type,
      'value_bp', d.percentage_bp, 'value_cents', d.amount_cents, 'allocation_method', 'across',
      'target_type', 'line_item', 'amount_cents', v_importe, 'lines', v_lineas_app);
    if v_cand ->> 'code' is not null then v_aceptados := v_aceptados || (v_cand ->> 'code'); end if;
  end loop;

  -- 6. Fase envío: como mucho uno, y con los mínimos medidos sobre el subtotal rebajado.
  for v_cand in select c from jsonb_array_elements(v_elegidos) c where c ->> 'class' = 'shipping' limit 1 loop
    select * into d from public.discounts where id = (v_cand ->> 'id')::uuid;
    v_motivo := case
      when d.min_subtotal_cents is not null and v_base - v_pedido_total < d.min_subtotal_cents then 'El pedido no llega al importe mínimo de este descuento.'
      when d.min_quantity is not null and v_cantidad_total < d.min_quantity then 'El pedido no llega a la cantidad mínima de este descuento.'
    end;
    if v_motivo is not null then
      if v_cand ->> 'source' = 'code' then
        v_rechazos := v_rechazos || jsonb_build_object('code', v_cand ->> 'code', 'reason', v_motivo);
      end if;
      continue;
    end if;
    v_envio_desc := p_envio_cents;
    v_apps := v_apps || jsonb_build_object('discount_id', d.id, 'source', v_cand ->> 'source', 'code', v_cand ->> 'code',
      'code_id', v_cand ->> 'code_id', 'title', d.title, 'class', 'shipping', 'value_type', 'percentage',
      'value_bp', 10000, 'value_cents', null, 'allocation_method', 'each', 'target_type', 'shipping_line',
      'amount_cents', v_envio_desc, 'lines', '[]'::jsonb);
    if v_cand ->> 'code' is not null then v_aceptados := v_aceptados || (v_cand ->> 'code'); end if;
  end loop;

  return jsonb_build_object(
    'applications', v_apps,
    'line_discounts', to_jsonb(v_linea_desc),
    'product_cents', v_prod_total,
    'order_cents', v_pedido_total,
    'shipping_cents', v_envio_desc,
    'total_cents', v_prod_total + v_pedido_total + v_envio_desc,
    'codes', to_jsonb(v_aceptados),
    'rejected', v_rechazos);
end $$;

-- Cálculo del pedido con descuentos --------------------------------------------------------
-- Misma función de siempre con tres parámetros más (códigos, cliente y clave del cliente).
-- Los impuestos se calculan después, sobre los importes ya rebajados.

drop function if exists privado.calcular_pedido(uuid, jsonb, uuid, text, boolean, boolean);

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

-- Clave del cliente para «una vez por cliente»: email en minúsculas o, si no hay, teléfono.
create or replace function privado.clave_cliente(p_email text, p_telefono text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(lower(btrim(coalesce(p_email, ''))), ''), nullif(btrim(coalesce(p_telefono, '')), ''))
$$;

-- Crear pedido con descuentos ---------------------------------------------------------------

drop function if exists privado.crear_pedido(uuid, jsonb, uuid, uuid, text, text, jsonb, jsonb, boolean, text, text, text, text[], jsonb, text, boolean);

create or replace function privado.crear_pedido(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_cliente uuid, p_email text, p_telefono text,
  p_envio jsonb, p_facturacion jsonb, p_pagado boolean, p_pasarela text, p_origen text,
  p_nota text default '', p_etiquetas text[] default '{}', p_atributos jsonb default '[]',
  p_autor text default 'staff', p_prueba boolean default false, p_codigos text[] default '{}'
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
  v_clave text;
  v_ids_lineas uuid[] := '{}';
  v_id_envio uuid;
  v_app jsonb;
  v_id_app uuid;
  v_asig jsonb;
  v_app_pos integer := 0;
  v_rechazo jsonb;
begin
  -- Bloquea la tienda: numeración sin huecos ni duplicados aunque lleguen dos pedidos a la vez.
  select * into s from public.stores where id = p_tienda for update;
  if p_cliente is not null then
    select * into c from public.customers where id = p_cliente and store_id = p_tienda;
    if c.id is null then raise exception 'Cliente no encontrado.' using errcode = 'P0002'; end if;
  end if;
  v_clave := privado.clave_cliente(coalesce(nullif(btrim(p_email), ''), c.email), coalesce(nullif(btrim(p_telefono), ''), c.phone));

  -- Bloquea los descuentos de los códigos: dos pedidos a la vez no pueden pasarse del límite de usos.
  perform 1 from public.discounts x join public.discount_codes dc on dc.discount_id = x.id
    where dc.store_id = p_tienda and upper(dc.code) = any(select upper(btrim(u)) from unnest(coalesce(p_codigos, '{}')) u)
    for update of x;

  v_calculo := privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, v_pais, coalesce(c.tax_exempt, false), true,
    coalesce(p_codigos, '{}'), p_cliente, v_clave);
  for v_rechazo in select * from jsonb_array_elements(v_calculo -> 'discount_codes_rejected') loop
    raise exception 'El código «%» no se puede usar: %', v_rechazo ->> 'code', v_rechazo ->> 'reason' using errcode = 'P0001';
  end loop;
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
    discount_cents, order_discount_cents, shipping_discount_cents, discount_codes,
    note, tags, custom_attributes, source_name, test)
  values (p_tienda, v_numero, s.order_prefix || v_numero, p_cliente,
    coalesce(nullif(btrim(p_email), ''), c.email), coalesce(nullif(btrim(p_telefono), ''), c.phone), coalesce(c.locale, s.locale),
    p_envio, coalesce(p_facturacion, p_envio),
    v_calculo ->> 'currency', (v_calculo ->> 'subtotal_cents')::bigint, (v_calculo ->> 'shipping_cents')::bigint,
    (v_calculo ->> 'tax_cents')::bigint, (v_calculo ->> 'total_cents')::bigint, (v_calculo ->> 'taxes_included')::boolean,
    v_calculo -> 'tax_lines',
    (v_calculo ->> 'discount_cents')::bigint, (v_calculo ->> 'order_discount_cents')::bigint,
    (v_calculo ->> 'shipping_discount_cents')::bigint,
    coalesce((select array_agg(x) from jsonb_array_elements_text(v_calculo -> 'discount_codes') x), '{}'),
    coalesce(p_nota, ''), coalesce(p_etiquetas, '{}'), coalesce(p_atributos, '[]'), p_origen, p_prueba)
  returning id into v_pedido;

  for v_linea in select * from jsonb_array_elements(v_calculo -> 'lines') loop
    insert into public.order_line_items (store_id, order_id, product_id, variant_id, title, variant_title, sku, vendor, image_url,
      quantity, unit_price_cents, taxable, requires_shipping, tracks_inventory, position, total_discount_cents)
    values (p_tienda, v_pedido, (v_linea ->> 'product_id')::uuid, (v_linea ->> 'variant_id')::uuid, v_linea ->> 'title',
      v_linea ->> 'variant_title', v_linea ->> 'sku', coalesce(v_linea ->> 'vendor', ''), v_linea ->> 'image_url',
      (v_linea ->> 'quantity')::int, (v_linea ->> 'unit_price_cents')::bigint, (v_linea ->> 'taxable')::boolean,
      (v_linea ->> 'requires_shipping')::boolean, (v_linea ->> 'tracks_inventory')::boolean, v_pos,
      coalesce((v_linea ->> 'discount_cents')::bigint, 0))
    returning id into v_id_app;
    v_ids_lineas := v_ids_lineas || v_id_app;
    v_pos := v_pos + 1;
    if (v_linea ->> 'tracks_inventory')::boolean then
      perform privado.mover_existencias(p_tienda, (v_linea ->> 'variant_id')::uuid, -(v_linea ->> 'quantity')::int, 'order', v_pedido);
    end if;
  end loop;

  if (v_calculo ->> 'shipping_cents')::bigint > 0 or v_calculo ->> 'shipping_title' is not null then
    insert into public.order_shipping_lines (store_id, order_id, title, price_cents, shipping_rate_id)
    values (p_tienda, v_pedido, v_calculo ->> 'shipping_title', (v_calculo ->> 'shipping_cents')::bigint, p_tarifa)
    returning id into v_id_envio;
  end if;

  -- Foto de los descuentos aplicados, su reparto por línea y el registro de usos.
  for v_app in select * from jsonb_array_elements(v_calculo -> 'discount_applications') loop
    insert into public.order_discount_applications (store_id, order_id, position, discount_id, source, code, title,
      discount_class, value_type, value_bp, value_cents, allocation_method, target_type, amount_cents)
    values (p_tienda, v_pedido, v_app_pos, (v_app ->> 'discount_id')::uuid, v_app ->> 'source', v_app ->> 'code', v_app ->> 'title',
      v_app ->> 'class', v_app ->> 'value_type', (v_app ->> 'value_bp')::integer, (v_app ->> 'value_cents')::bigint,
      v_app ->> 'allocation_method', v_app ->> 'target_type', (v_app ->> 'amount_cents')::bigint)
    returning id into v_id_app;
    v_app_pos := v_app_pos + 1;
    if v_app ->> 'target_type' = 'shipping_line' then
      insert into public.order_discount_allocations (store_id, application_id, shipping_line_id, amount_cents)
      values (p_tienda, v_id_app, v_id_envio, (v_app ->> 'amount_cents')::bigint);
    else
      for v_asig in select * from jsonb_array_elements(v_app -> 'lines') loop
        insert into public.order_discount_allocations (store_id, application_id, line_item_id, amount_cents)
        values (p_tienda, v_id_app, v_ids_lineas[(v_asig ->> 'index')::integer + 1], (v_asig ->> 'amount_cents')::bigint);
      end loop;
    end if;
    if not p_prueba then
      insert into public.discount_redemptions (store_id, discount_id, code_id, order_id, customer_key, amount_cents)
      values (p_tienda, (v_app ->> 'discount_id')::uuid, (v_app ->> 'code_id')::uuid, v_pedido, v_clave, (v_app ->> 'amount_cents')::bigint);
      update public.discounts set usage_count = usage_count + 1 where id = (v_app ->> 'discount_id')::uuid;
      if v_app ->> 'code_id' is not null then
        update public.discount_codes set usage_count = usage_count + 1 where id = (v_app ->> 'code_id')::uuid;
      end if;
    end if;
  end loop;

  perform privado.evento(p_tienda, 'order', v_pedido, 'order.placed',
    case p_origen when 'admin' then 'Pedido creado desde el panel.' else 'Pedido realizado en la tienda.' end,
    jsonb_build_object('total_cents', v_calculo -> 'total_cents', 'discount_cents', v_calculo -> 'discount_cents',
      'discount_codes', v_calculo -> 'discount_codes'), p_autor);

  if p_pagado then
    perform privado.registrar_cobro(v_pedido, coalesce(p_pasarela, 'manual'), null, p_autor);
  end if;
  if p_cliente is not null then perform privado.recalcular_cliente(p_cliente); end if;
  return v_pedido;
end $$;

-- Presupuesto y pedido manual con códigos --------------------------------------------------

drop function if exists public.presupuesto_pedido(uuid, jsonb, uuid, text, uuid);
create or replace function public.presupuesto_pedido(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_pais text, p_cliente uuid, p_codigos text[] default '{}', p_email text default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.customers%rowtype;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  select * into c from public.customers where id = p_cliente and store_id = p_tienda;
  -- Vista previa: sin tarifa válida aún, devuelve el total sin envío y el aviso en `warning`.
  return privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, upper(p_pais), coalesce(c.tax_exempt, false), false,
    coalesce(p_codigos, '{}'), c.id, privado.clave_cliente(coalesce(nullif(btrim(p_email), ''), c.email), c.phone));
end $$;

drop function if exists public.crear_pedido_manual(uuid, jsonb, uuid, uuid, text, text, jsonb, boolean, text, text[]);
create or replace function public.crear_pedido_manual(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_cliente uuid, p_email text, p_telefono text,
  p_envio jsonb, p_pagado boolean, p_nota text, p_etiquetas text[], p_codigos text[] default '{}'
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_cliente is null and nullif(btrim(p_email), '') is null and nullif(btrim(p_telefono), '') is null then
    raise exception 'El pedido necesita un cliente, un email o un teléfono.' using errcode = 'P0001';
  end if;
  return privado.crear_pedido(p_tienda, p_lineas, p_tarifa, p_cliente, p_email, p_telefono, p_envio, null,
    p_pagado, 'manual', 'admin', p_nota, p_etiquetas, '[]', 'staff', false, p_codigos);
end $$;

-- Gestión desde el panel -------------------------------------------------------------------
-- Un único punto de escritura: valida, guarda el descuento, sus códigos, objetivos y clientes.
-- `p_datos` lleva las columnas editables de `discounts`. Devuelve el id.

create or replace function public.guardar_descuento(
  p_tienda uuid, p_id uuid, p_datos jsonb, p_codigos text[], p_objetivos jsonb, p_clientes uuid[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_metodo text := p_datos ->> 'method';
  v_tipo text := p_datos ->> 'kind';
  v_actual public.discounts%rowtype;
  v_fila public.discounts%rowtype;
  v_codigo text;
  v_obj jsonb;
  v_codigos text[];
  v_existente uuid;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if v_id is not null then
    select * into v_actual from public.discounts where id = v_id and store_id = p_tienda for update;
    if v_actual.id is null then raise exception 'Descuento no encontrado.' using errcode = 'P0002'; end if;
    -- Como en la referencia: el método y el tipo no cambian una vez creado.
    v_metodo := v_actual.method;
    v_tipo := v_actual.kind;
  end if;

  v_codigos := coalesce((select array_agg(distinct btrim(c)) from unnest(coalesce(p_codigos, '{}')) c where btrim(c) <> ''), '{}');
  if v_metodo = 'code' and cardinality(v_codigos) = 0 then
    raise exception 'Un descuento por código necesita al menos un código.' using errcode = 'P0001';
  end if;
  if v_metodo = 'automatic' and cardinality(v_codigos) > 0 then
    raise exception 'Un descuento automático no lleva códigos.' using errcode = 'P0001';
  end if;
  if cardinality(v_codigos) > 250 then
    raise exception 'Como máximo 250 códigos por vez.' using errcode = 'P0001';
  end if;
  if (select count(*) from (select upper(c) from unnest(v_codigos) c group by 1 having count(*) > 1) x) > 0 then
    raise exception 'Hay códigos repetidos (no se distinguen mayúsculas).' using errcode = 'P0001';
  end if;
  foreach v_codigo in array v_codigos loop
    if v_codigo !~ '^[A-Za-z0-9_-]{3,64}$' then
      raise exception 'El código «%» no es válido: de 3 a 64 letras sin tilde, números, guion o guion bajo.', v_codigo using errcode = 'P0001';
    end if;
    select discount_id into v_existente from public.discount_codes
      where store_id = p_tienda and upper(code) = upper(v_codigo) and discount_id is distinct from v_id;
    if v_existente is not null then
      raise exception 'El código «%» ya existe en otro descuento.', v_codigo using errcode = 'P0001';
    end if;
  end loop;

  -- La fila completa se arma primero: los CHECK exigen que tipo, valor y condiciones casen a la vez.
  v_fila.id := coalesce(v_id, gen_random_uuid());
  v_fila.store_id := p_tienda;
  v_fila.method := v_metodo;
  v_fila.kind := v_tipo;
  v_fila.discount_class := case v_tipo when 'amount_order' then 'order' when 'free_shipping' then 'shipping' else 'product' end;
  v_fila.title := coalesce(nullif(btrim(p_datos ->> 'title'), ''), v_codigos[1], v_actual.title, 'Descuento');
  v_fila.value_type := p_datos ->> 'value_type';
  v_fila.percentage_bp := (p_datos ->> 'percentage_bp')::integer;
  v_fila.amount_cents := (p_datos ->> 'amount_cents')::bigint;
  v_fila.applies_on_each_item := coalesce((p_datos ->> 'applies_on_each_item')::boolean, false);
  v_fila.applies_to := coalesce(p_datos ->> 'applies_to', 'all');
  v_fila.min_subtotal_cents := (p_datos ->> 'min_subtotal_cents')::bigint;
  v_fila.min_quantity := (p_datos ->> 'min_quantity')::integer;
  v_fila.buys_type := p_datos ->> 'buys_type';
  v_fila.buys_quantity := (p_datos ->> 'buys_quantity')::integer;
  v_fila.buys_amount_cents := (p_datos ->> 'buys_amount_cents')::bigint;
  v_fila.buys_applies_to := p_datos ->> 'buys_applies_to';
  v_fila.gets_quantity := (p_datos ->> 'gets_quantity')::integer;
  v_fila.gets_effect := p_datos ->> 'gets_effect';
  v_fila.gets_percentage_bp := (p_datos ->> 'gets_percentage_bp')::integer;
  v_fila.gets_amount_cents := (p_datos ->> 'gets_amount_cents')::bigint;
  v_fila.uses_per_order_limit := (p_datos ->> 'uses_per_order_limit')::integer;
  v_fila.ship_all_countries := coalesce((p_datos ->> 'ship_all_countries')::boolean, true);
  v_fila.ship_countries := coalesce((select array_agg(upper(x)) from jsonb_array_elements_text(p_datos -> 'ship_countries') x), '{}');
  v_fila.ship_max_rate_cents := (p_datos ->> 'ship_max_rate_cents')::bigint;
  v_fila.eligibility := coalesce(p_datos ->> 'eligibility', 'all');
  v_fila.usage_limit := case when v_metodo = 'code' then (p_datos ->> 'usage_limit')::integer end;
  v_fila.once_per_customer := v_metodo = 'code' and coalesce((p_datos ->> 'once_per_customer')::boolean, false);
  v_fila.combines_product := coalesce((p_datos ->> 'combines_product')::boolean, false);
  v_fila.combines_order := coalesce((p_datos ->> 'combines_order')::boolean, false);
  v_fila.combines_shipping := coalesce((p_datos ->> 'combines_shipping')::boolean, false);
  v_fila.starts_at := coalesce((p_datos ->> 'starts_at')::timestamptz, v_actual.starts_at, now());
  v_fila.ends_at := (p_datos ->> 'ends_at')::timestamptz;
  v_fila.usage_count := coalesce(v_actual.usage_count, 0);
  v_fila.tags := coalesce((select array_agg(btrim(x)) from jsonb_array_elements_text(p_datos -> 'tags') x where btrim(x) <> ''), '{}');
  v_fila.created_at := coalesce(v_actual.created_at, now());
  v_fila.updated_at := now();

  if v_id is null then
    insert into public.discounts select v_fila.*;
    v_id := v_fila.id;
  else
    update public.discounts set
      (title, value_type, percentage_bp, amount_cents, applies_on_each_item, applies_to, min_subtotal_cents, min_quantity,
       buys_type, buys_quantity, buys_amount_cents, buys_applies_to, gets_quantity, gets_effect, gets_percentage_bp,
       gets_amount_cents, uses_per_order_limit, ship_all_countries, ship_countries, ship_max_rate_cents, eligibility,
       usage_limit, once_per_customer, combines_product, combines_order, combines_shipping, starts_at, ends_at, tags) =
      (v_fila.title, v_fila.value_type, v_fila.percentage_bp, v_fila.amount_cents, v_fila.applies_on_each_item, v_fila.applies_to,
       v_fila.min_subtotal_cents, v_fila.min_quantity, v_fila.buys_type, v_fila.buys_quantity, v_fila.buys_amount_cents,
       v_fila.buys_applies_to, v_fila.gets_quantity, v_fila.gets_effect, v_fila.gets_percentage_bp, v_fila.gets_amount_cents,
       v_fila.uses_per_order_limit, v_fila.ship_all_countries, v_fila.ship_countries, v_fila.ship_max_rate_cents,
       v_fila.eligibility, v_fila.usage_limit, v_fila.once_per_customer, v_fila.combines_product, v_fila.combines_order,
       v_fila.combines_shipping, v_fila.starts_at, v_fila.ends_at, v_fila.tags)
    where id = v_id;
  end if;

  -- Códigos: se conservan los que siguen (con sus usos) y se borran los quitados.
  delete from public.discount_codes where discount_id = v_id and not (upper(code) = any(select upper(c) from unnest(v_codigos) c));
  insert into public.discount_codes (store_id, discount_id, code)
    select p_tienda, v_id, c from unnest(v_codigos) c
    where not exists (select 1 from public.discount_codes x where x.discount_id = v_id and upper(x.code) = upper(c));

  -- Objetivos: solo productos, variantes y colecciones de esta tienda (máx. 100 por lado).
  delete from public.discount_targets where discount_id = v_id;
  for v_obj in select * from jsonb_array_elements(coalesce(p_objetivos, '[]')) loop
    if (v_obj ->> 'product_id') is not null and not exists (select 1 from public.products where id = (v_obj ->> 'product_id')::uuid and store_id = p_tienda)
       or (v_obj ->> 'variant_id') is not null and not exists (select 1 from public.product_variants where id = (v_obj ->> 'variant_id')::uuid and store_id = p_tienda)
       or (v_obj ->> 'collection_id') is not null and not exists (select 1 from public.collections where id = (v_obj ->> 'collection_id')::uuid and store_id = p_tienda) then
      raise exception 'Uno de los productos o colecciones ya no existe.' using errcode = 'P0002';
    end if;
    insert into public.discount_targets (discount_id, store_id, side, product_id, variant_id, collection_id)
    values (v_id, p_tienda, coalesce(v_obj ->> 'side', 'gets'), (v_obj ->> 'product_id')::uuid, (v_obj ->> 'variant_id')::uuid, (v_obj ->> 'collection_id')::uuid);
  end loop;
  if exists (select 1 from public.discount_targets where discount_id = v_id group by side having count(*) > 100) then
    raise exception 'Como máximo 100 productos o colecciones por lado.' using errcode = 'P0001';
  end if;

  delete from public.discount_customers where discount_id = v_id;
  insert into public.discount_customers (discount_id, store_id, customer_id)
    select v_id, p_tienda, c from unnest(coalesce(p_clientes, '{}')) c
    where exists (select 1 from public.customers where id = c and store_id = p_tienda)
    on conflict do nothing;

  perform privado.validar_descuento(v_id);
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), case when p_id is null then 'discount.create' else 'discount.update' end, 'discount', v_id::text,
    jsonb_build_object('title', (select title from public.discounts where id = v_id)));
  return v_id;
end $$;

-- Reglas que dependen de varias tablas (las de una sola fila están en los CHECK).
create or replace function privado.validar_descuento(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.discounts%rowtype;
begin
  select * into d from public.discounts where id = p_id;
  if d.applies_to in ('products', 'collections') and not exists (
      select 1 from public.discount_targets where discount_id = p_id and side = 'gets') then
    raise exception 'Elige al menos un producto o una colección.' using errcode = 'P0001';
  end if;
  if d.kind = 'bxgy' and not exists (select 1 from public.discount_targets where discount_id = p_id and side = 'buys') then
    raise exception 'Elige qué tiene que comprar el cliente.' using errcode = 'P0001';
  end if;
  if d.eligibility = 'customers' and not exists (select 1 from public.discount_customers where discount_id = p_id) then
    raise exception 'Elige al menos un cliente.' using errcode = 'P0001';
  end if;
  if d.method = 'automatic' and privado.estado_descuento(d.starts_at, d.ends_at) <> 'expired' and (
      select count(*) from public.discounts x where x.store_id = d.store_id and x.method = 'automatic'
        and privado.estado_descuento(x.starts_at, x.ends_at) <> 'expired') > 25 then
    raise exception 'Como máximo 25 descuentos automáticos activos o programados por tienda.' using errcode = 'P0001';
  end if;
end $$;

-- Activar, desactivar y borrar en bloque. Desactivar = fin ahora; activar = empieza ya y sin fin.
create or replace function public.cambiar_descuentos(p_tienda uuid, p_ids uuid[], p_accion text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_id uuid;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_accion = 'desactivar' then
    update public.discounts set ends_at = now(), starts_at = least(starts_at, now() - interval '1 second')
      where store_id = p_tienda and id = any(p_ids) and privado.estado_descuento(starts_at, ends_at) <> 'expired';
  elsif p_accion = 'activar' then
    update public.discounts set starts_at = least(starts_at, now()), ends_at = null
      where store_id = p_tienda and id = any(p_ids);
    foreach v_id in array p_ids loop perform privado.validar_descuento(v_id); end loop;
  elsif p_accion = 'borrar' then
    delete from public.discounts where store_id = p_tienda and id = any(p_ids);
  else
    raise exception 'Acción no válida.' using errcode = 'P0001';
  end if;
  get diagnostics v_n = row_count;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
    select p_tienda, (select auth.uid()), 'discount.' || p_accion, 'discount', x::text, '{}'::jsonb from unnest(p_ids) x;
  return v_n;
end $$;

-- Permisos y RLS ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['discounts', 'discount_codes', 'discount_targets', 'discount_customers', 'discount_redemptions',
                           'order_discount_applications', 'order_discount_allocations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (privado.es_miembro(store_id))', t || '_miembros_leen', t);
  end loop;
end $$;

revoke all on function privado.estado_descuento(timestamptz, timestamptz), privado.repartir(bigint, bigint[]),
  privado.linea_entra(uuid, text, text, uuid, uuid), privado.rebaja_producto(public.discounts, jsonb),
  privado.calcular_descuentos(uuid, jsonb, bigint, text, boolean, text[], uuid, text),
  privado.calcular_pedido(uuid, jsonb, uuid, text, boolean, boolean, text[], uuid, text),
  privado.clave_cliente(text, text),
  privado.crear_pedido(uuid, jsonb, uuid, uuid, text, text, jsonb, jsonb, boolean, text, text, text, text[], jsonb, text, boolean, text[]),
  privado.validar_descuento(uuid) from public, anon, authenticated;
grant execute on function privado.estado_descuento(timestamptz, timestamptz) to authenticated;

revoke all on function public.presupuesto_pedido(uuid, jsonb, uuid, text, uuid, text[], text),
  public.crear_pedido_manual(uuid, jsonb, uuid, uuid, text, text, jsonb, boolean, text, text[], text[]),
  public.guardar_descuento(uuid, uuid, jsonb, text[], jsonb, uuid[]),
  public.cambiar_descuentos(uuid, uuid[], text) from public, anon;
grant execute on function public.presupuesto_pedido(uuid, jsonb, uuid, text, uuid, text[], text),
  public.crear_pedido_manual(uuid, jsonb, uuid, uuid, text, text, jsonb, boolean, text, text[], text[]),
  public.guardar_descuento(uuid, uuid, jsonb, text[], jsonb, uuid[]),
  public.cambiar_descuentos(uuid, uuid[], text) to authenticated;
