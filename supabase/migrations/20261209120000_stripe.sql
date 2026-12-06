-- Bloque 6: Stripe por tienda y checkout.
--
-- Cada tienda conecta SU cuenta de Stripe pegando una clave (mejor restringida, rk_…) en
-- Configuración › Pagos. La clave y el secreto del webhook se guardan cifrados (AES-256-GCM con
-- KONPIFY_CLAVE_MAESTRA, en el servidor); la base de datos nunca ve el texto en claro.
--
-- Flujo: la tienda pide un checkout (POST /checkouts, clave de servidor) → Konpify recalcula todo
-- con calcular_pedido, guarda una foto en `checkouts` y crea la sesión de Stripe → el cliente paga →
-- el webhook de Stripe (o la comprobación directa con Stripe al volver el cliente) llama a
-- privado.completar_checkout, que crea el pedido con privado.crear_pedido en una transacción.

-- Proveedor de pago por tienda -------------------------------------------------------------

create table public.payment_providers (
  store_id uuid primary key references public.stores (id) on delete cascade,
  provider text not null default 'stripe' check (provider = 'stripe'),
  mode text not null check (mode in ('test', 'live')),
  key_kind text not null check (key_kind in ('secret', 'restricted')),
  key_last4 text not null check (key_last4 ~ '^[A-Za-z0-9]{4}$'),
  secret_key_enc text not null,
  account_id text,
  account_name text,
  webhook_endpoint_id text,
  webhook_secret_enc text,
  connected_by uuid references auth.users (id) on delete set null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payment_providers enable row level security;
revoke all on table public.payment_providers from anon, authenticated;
-- Los miembros ven el estado, nunca los secretos cifrados.
grant select (store_id, provider, mode, key_kind, key_last4, account_id, account_name, webhook_endpoint_id, connected_at, updated_at)
  on public.payment_providers to authenticated;
create policy payment_providers_miembros on public.payment_providers for select to authenticated
  using (privado.es_miembro(store_id));

-- Guardar o quitar la conexión: solo el dueño. Los valores cifrados llegan ya cifrados del servidor.
create or replace function public.guardar_proveedor_pago(
  p_tienda uuid, p_modo text, p_tipo_clave text, p_last4 text, p_clave_enc text,
  p_cuenta text, p_nombre_cuenta text, p_webhook_id text, p_webhook_secreto_enc text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda conecta los pagos.' using errcode = '42501';
  end if;
  if p_clave_enc !~ '^v1:' or (p_webhook_secreto_enc is not null and p_webhook_secreto_enc !~ '^v1:') then
    raise exception 'Los secretos tienen que llegar cifrados.' using errcode = 'P0001';
  end if;
  insert into public.payment_providers (store_id, mode, key_kind, key_last4, secret_key_enc, account_id, account_name,
    webhook_endpoint_id, webhook_secret_enc, connected_by)
  values (p_tienda, p_modo, p_tipo_clave, p_last4, p_clave_enc, p_cuenta, p_nombre_cuenta, p_webhook_id, p_webhook_secreto_enc, (select auth.uid()))
  on conflict (store_id) do update set mode = excluded.mode, key_kind = excluded.key_kind, key_last4 = excluded.key_last4,
    secret_key_enc = excluded.secret_key_enc, account_id = excluded.account_id, account_name = excluded.account_name,
    webhook_endpoint_id = excluded.webhook_endpoint_id, webhook_secret_enc = excluded.webhook_secret_enc,
    connected_by = excluded.connected_by, updated_at = now();
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), 'payments.connect', 'payment_provider', p_tienda::text,
    jsonb_build_object('mode', p_modo, 'key_kind', p_tipo_clave, 'last4', p_last4, 'account', p_cuenta, 'webhook', p_webhook_id is not null));
end $$;

create or replace function public.quitar_proveedor_pago(p_tienda uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda conecta los pagos.' using errcode = '42501';
  end if;
  delete from public.payment_providers where store_id = p_tienda;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id)
  values (p_tienda, (select auth.uid()), 'payments.disconnect', 'payment_provider', p_tienda::text);
end $$;

revoke all on function public.guardar_proveedor_pago(uuid, text, text, text, text, text, text, text, text), public.quitar_proveedor_pago(uuid)
  from public, anon, authenticated;
grant execute on function public.guardar_proveedor_pago(uuid, text, text, text, text, text, text, text, text), public.quitar_proveedor_pago(uuid)
  to authenticated;

-- Checkouts ---------------------------------------------------------------------------------

create table public.checkouts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'completed', 'expired', 'failed', 'needs_review')),
  mode text not null check (mode in ('test', 'live')),
  lines jsonb not null,
  discount_codes text[] not null default '{}',
  shipping_rate_id uuid,
  country text check (country ~ '^[A-Z]{2}$'),
  email text,
  note text not null default '' check (char_length(note) <= 5000),
  custom_attributes jsonb not null default '[]',
  storefront_session_id uuid,
  currency text not null,
  expected_total_cents bigint not null check (expected_total_cents >= 0),
  calculation jsonb not null,
  stripe_session_id text unique,
  stripe_payment_intent_id text,
  amount_paid_cents bigint,
  idempotency_key text check (char_length(idempotency_key) <= 255),
  order_id uuid,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, store_id),
  unique (store_id, idempotency_key),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete set null (order_id)
);

create index checkouts_store_idx on public.checkouts (store_id, created_at desc);
create index checkouts_revisar_idx on public.checkouts (store_id) where status = 'needs_review';

alter table public.checkouts enable row level security;
revoke all on table public.checkouts from anon, authenticated;
grant select (id, store_id, status, mode, email, currency, expected_total_cents, stripe_session_id, stripe_payment_intent_id,
  amount_paid_cents, order_id, error, created_at, completed_at) on public.checkouts to authenticated;
create policy checkouts_miembros on public.checkouts for select to authenticated using (privado.es_miembro(store_id));

-- Idempotencia de los eventos de Stripe: cada evento se procesa una sola vez.
create table public.stripe_events (
  event_id text primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  type text not null,
  processed_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on table public.stripe_events from anon, authenticated;

-- Calcular un checkout (servidor, con la clave de servidor ya verificada) -------------------
-- Igual que el pedido final: estricto (existencias, códigos), con la clave del cliente si se da
-- el email, para comprobar los códigos de un uso por cliente o de clientes concretos.
create or replace function privado.calcular_checkout(
  p_tienda uuid, p_lineas jsonb, p_tarifa uuid, p_pais text, p_codigos text[], p_email text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.customers%rowtype;
  v_linea jsonb;
begin
  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    if not exists (
      select 1 from public.product_variants pv join public.products p on p.id = pv.product_id
      where pv.id = (v_linea ->> 'variant_id')::uuid and pv.store_id = p_tienda and p.status in ('active', 'unlisted')
    ) then
      raise exception 'Uno de los productos no está a la venta.' using errcode = 'P0002';
    end if;
  end loop;
  if p_tarifa is not null and not exists (select 1 from public.shipping_rates where id = p_tarifa and store_id = p_tienda and active) then
    raise exception 'La tarifa de envío no existe.' using errcode = 'P0002';
  end if;
  if nullif(btrim(p_email), '') is not null then
    select * into c from public.customers where store_id = p_tienda and lower(email) = lower(btrim(p_email));
  end if;
  return privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, upper(p_pais), coalesce(c.tax_exempt, false), true,
    coalesce(p_codigos, '{}'), c.id, privado.clave_cliente(nullif(btrim(p_email), ''), null));
end $$;

-- Completar un checkout pagado ---------------------------------------------------------------
-- p_pago: { session_id, payment_intent, amount_paid_cents, email, name, phone, shipping: {name, address{...}} }
-- Devuelve el id del pedido, o null si no se pudo crear (queda en «needs_review» con el motivo:
-- el cliente ha pagado, así que la tienda lo resuelve a mano: crear el pedido o reembolsar).
create or replace function privado.completar_checkout(p_checkout uuid, p_pago jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k public.checkouts%rowtype;
  v_email text := nullif(btrim(p_pago ->> 'email'), '');
  v_nombre text := coalesce(nullif(btrim(p_pago #>> '{shipping,name}'), ''), nullif(btrim(p_pago ->> 'name'), ''), '');
  v_cliente uuid;
  v_pedido uuid;
  v_envio jsonb;
  v_dir jsonb := p_pago #> '{shipping,address}';
  v_pagado bigint := (p_pago ->> 'amount_paid_cents')::bigint;
  v_total bigint;
begin
  select * into k from public.checkouts where id = p_checkout for update;
  if k.id is null then raise exception 'Checkout no encontrado.' using errcode = 'P0002'; end if;
  if k.status = 'completed' then return k.order_id; end if;
  if k.status = 'needs_review' then return null; end if;

  update public.checkouts set stripe_payment_intent_id = p_pago ->> 'payment_intent', amount_paid_cents = v_pagado,
    email = coalesce(v_email, email)
  where id = k.id;

  if jsonb_typeof(v_dir) = 'object' then
    v_envio := jsonb_build_object(
      'first_name', split_part(v_nombre, ' ', 1),
      'last_name', nullif(btrim(substr(v_nombre, length(split_part(v_nombre, ' ', 1)) + 1)), ''),
      'address1', v_dir ->> 'line1', 'address2', v_dir ->> 'line2', 'city', v_dir ->> 'city',
      'province', v_dir ->> 'state', 'zip', v_dir ->> 'postal_code', 'country_code', upper(v_dir ->> 'country'),
      'phone', nullif(btrim(p_pago ->> 'phone'), ''));
  end if;

  begin
    -- Cliente por email: se reutiliza o se crea (sin consentimiento de marketing).
    if coalesce(v_email, k.email) is not null then
      select id into v_cliente from public.customers where store_id = k.store_id and lower(email) = lower(coalesce(v_email, k.email));
      if v_cliente is null then
        insert into public.customers (store_id, first_name, last_name, email)
        values (k.store_id, left(split_part(v_nombre, ' ', 1), 100),
          left(coalesce(nullif(btrim(substr(v_nombre, length(split_part(v_nombre, ' ', 1)) + 1)), ''), ''), 100),
          lower(coalesce(v_email, k.email)))
        returning id into v_cliente;
      end if;
    end if;

    v_pedido := privado.crear_pedido(k.store_id, k.lines, k.shipping_rate_id, v_cliente, coalesce(v_email, k.email),
      nullif(btrim(p_pago ->> 'phone'), ''), v_envio, null, false, 'stripe', 'web', k.note, '{}', k.custom_attributes,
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

revoke all on function privado.calcular_checkout(uuid, jsonb, uuid, text, text[], text), privado.completar_checkout(uuid, jsonb)
  from public, anon, authenticated;

-- Pedidos pagados en Stripe que no llegaron a crearse: el dueño los marca como resueltos.
create or replace function public.resolver_checkout(p_checkout uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.checkouts%rowtype;
begin
  select * into k from public.checkouts where id = p_checkout;
  if k.id is null or not privado.es_miembro(k.store_id) then raise exception 'Checkout no encontrado.' using errcode = 'P0002'; end if;
  if k.status <> 'needs_review' then raise exception 'Este pago no está pendiente de revisión.' using errcode = 'P0001'; end if;
  update public.checkouts set status = 'failed', error = coalesce(error, '') || ' · Resuelto a mano.' where id = k.id;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id)
  values (k.store_id, (select auth.uid()), 'checkout.resolve', 'checkout', k.id::text);
end $$;

revoke all on function public.resolver_checkout(uuid) from public, anon, authenticated;
grant execute on function public.resolver_checkout(uuid) to authenticated;
