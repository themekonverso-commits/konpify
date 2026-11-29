-- Bloque 5 · Clientes, direcciones, envío e impuestos.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  first_name text not null default '' check (char_length(first_name) <= 100),
  last_name text not null default '' check (char_length(last_name) <= 100),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  locale text not null default 'es-ES' check (char_length(locale) between 2 and 12),
  note text not null default '' check (char_length(note) <= 5000),
  tags text[] not null default '{}' check (cardinality(tags) <= 250),
  state text not null default 'enabled' check (state in ('enabled', 'disabled', 'invited', 'declined')),
  tax_exempt boolean not null default false,
  tax_id text check (tax_id is null or char_length(tax_id) <= 32),
  email_marketing_state text not null default 'not_subscribed'
    check (email_marketing_state in ('not_subscribed', 'pending', 'subscribed', 'unsubscribed', 'invalid')),
  email_marketing_updated_at timestamptz,
  sms_marketing_state text not null default 'not_subscribed'
    check (sms_marketing_state in ('not_subscribed', 'pending', 'subscribed', 'unsubscribed', 'invalid')),
  whatsapp_marketing_state text not null default 'not_subscribed'
    check (whatsapp_marketing_state in ('not_subscribed', 'pending', 'subscribed', 'unsubscribed', 'invalid')),
  default_address_id uuid,
  -- Cifras: las mantiene la base de datos al registrar pagos y reembolsos (bloque 7).
  orders_count integer not null default 0 check (orders_count >= 0),
  amount_spent_cents bigint not null default 0,
  last_order_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  -- Un cliente se identifica por email o por teléfono: al menos uno.
  check (email is not null or phone is not null)
);

create unique index customers_email_unico on public.customers (store_id, lower(email)) where email is not null;
create unique index customers_telefono_unico on public.customers (store_id, phone) where phone is not null;
create index customers_store_idx on public.customers (store_id, updated_at desc);

create trigger customers_updated_at before update on public.customers
  for each row execute function privado.tocar_updated_at();

-- Consentimiento de marketing: se exige un canal de contacto y se guarda la fecha del cambio.
create or replace function privado.consentimiento_cliente()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.email is null and new.email_marketing_state = 'subscribed' then
    raise exception 'Sin email no puede aceptar marketing por email.' using errcode = 'P0001';
  end if;
  if new.phone is null and (new.sms_marketing_state = 'subscribed' or new.whatsapp_marketing_state = 'subscribed') then
    raise exception 'Sin teléfono no puede aceptar marketing por SMS o WhatsApp.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' or new.email_marketing_state is distinct from old.email_marketing_state then
    new.email_marketing_updated_at := now();
  end if;
  return new;
end $$;

create trigger customers_consentimiento before insert or update on public.customers
  for each row execute function privado.consentimiento_cliente();

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  customer_id uuid not null,
  first_name text not null default '' check (char_length(first_name) <= 100),
  last_name text not null default '' check (char_length(last_name) <= 100),
  company text not null default '' check (char_length(company) <= 255),
  address1 text not null check (char_length(btrim(address1)) between 1 and 255),
  address2 text not null default '' check (char_length(address2) <= 255),
  city text not null check (char_length(btrim(city)) between 1 and 120),
  province text not null default '' check (char_length(province) <= 120),
  province_code text not null default '' check (char_length(province_code) <= 10),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  zip text not null default '' check (char_length(zip) <= 20),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  created_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (customer_id, store_id) references public.customers (id, store_id) on delete cascade
);

create index customer_addresses_cliente_idx on public.customer_addresses (customer_id);

alter table public.customers
  add constraint customers_direccion_fk foreign key (default_address_id, store_id)
  references public.customer_addresses (id, store_id) on delete set null (default_address_id);

-- Tarifas de envío e impuestos ---------------------------------------------------------

create table public.shipping_rates (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  price_cents bigint not null check (price_cents between 0 and 100000000),
  country_codes text[] not null check (cardinality(country_codes) between 1 and 250),
  min_subtotal_cents bigint check (min_subtotal_cents is null or min_subtotal_cents >= 0),
  max_subtotal_cents bigint check (max_subtotal_cents is null or max_subtotal_cents >= 0),
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  check (min_subtotal_cents is null or max_subtotal_cents is null or min_subtotal_cents <= max_subtotal_cents)
);

create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  rate numeric(6, 4) not null check (rate >= 0 and rate < 1),
  applies_to_shipping boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, country_code)
);

-- Metacampos de clientes: el dueño tiene que existir (completa el bloque 3).
create or replace function privado.coherencia_metacampo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d public.metafield_definitions%rowtype;
  v_existe boolean;
begin
  select * into d from public.metafield_definitions where id = new.definition_id and store_id = new.store_id;
  if d.id is null then
    raise exception 'Definición no encontrada.' using errcode = 'P0002';
  end if;
  new.owner_type := d.owner_type;
  new.namespace := d.namespace;
  new.key := d.key;
  new.type := d.type;

  v_existe := case d.owner_type
    when 'PRODUCT' then exists (select 1 from public.products where id = new.owner_id and store_id = new.store_id)
    when 'PRODUCTVARIANT' then exists (select 1 from public.product_variants where id = new.owner_id and store_id = new.store_id)
    when 'COLLECTION' then exists (select 1 from public.collections where id = new.owner_id and store_id = new.store_id)
    when 'CUSTOMER' then exists (select 1 from public.customers where id = new.owner_id and store_id = new.store_id)
    -- ORDER: se añade con los pedidos (bloque 7).
    else true
  end;
  if not v_existe then
    raise exception 'El recurso al que pertenece el metacampo no existe en esta tienda.' using errcode = 'P0002';
  end if;
  return new;
end $$;

create trigger customers_borrar_metacampos after delete on public.customers
  for each row execute function privado.borrar_metacampos_del_dueno('CUSTOMER');

-- Auditoría: altas, bajas y cambios de consentimiento (prueba ante una reclamación RGPD).
create or replace function privado.auditar_cliente()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_fila record;
begin
  if tg_op = 'DELETE' then v_fila := old; else v_fila := new; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.stores where id = v_fila.store_id) then return null; end if;
  if tg_op = 'UPDATE' and new.email_marketing_state is not distinct from old.email_marketing_state
     and new.sms_marketing_state is not distinct from old.sms_marketing_state
     and new.whatsapp_marketing_state is not distinct from old.whatsapp_marketing_state then
    return null;
  end if;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (v_fila.store_id, (select auth.uid()), 'customer.' || lower(tg_op), 'customer', v_fila.id::text,
    -- Sin datos personales en el registro: solo los estados de consentimiento.
    jsonb_build_object('email_marketing', v_fila.email_marketing_state, 'sms_marketing', v_fila.sms_marketing_state,
                       'whatsapp_marketing', v_fila.whatsapp_marketing_state));
  return null;
end $$;

create trigger customers_auditoria after insert or update or delete on public.customers
  for each row execute function privado.auditar_cliente();

-- Permisos y RLS -----------------------------------------------------------------------

revoke all on table public.customers, public.customer_addresses, public.shipping_rates, public.tax_rates from anon, authenticated;

-- Las cifras (pedidos, gasto) no se editan desde el panel: las mantiene la base de datos.
grant select on table public.customers to authenticated;
grant insert (store_id, first_name, last_name, email, phone, locale, note, tags, state, tax_exempt, tax_id,
  email_marketing_state, sms_marketing_state, whatsapp_marketing_state, default_address_id) on public.customers to authenticated;
grant update (first_name, last_name, email, phone, locale, note, tags, state, tax_exempt, tax_id,
  email_marketing_state, sms_marketing_state, whatsapp_marketing_state, default_address_id) on public.customers to authenticated;
grant delete on public.customers to authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;
-- Envío e impuestos: lo lee cualquier miembro; lo cambia el dueño (políticas abajo).
grant select, insert, update, delete on public.shipping_rates, public.tax_rates to authenticated;

alter table public.customers enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.shipping_rates enable row level security;
alter table public.tax_rates enable row level security;

create policy customers_miembros on public.customers for all to authenticated
  using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id));
create policy customer_addresses_miembros on public.customer_addresses for all to authenticated
  using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id));
create policy shipping_rates_leer on public.shipping_rates for select to authenticated using (privado.es_miembro(store_id));
create policy shipping_rates_duenos on public.shipping_rates for all to authenticated
  using (privado.es_dueno(store_id)) with check (privado.es_dueno(store_id));
create policy tax_rates_leer on public.tax_rates for select to authenticated using (privado.es_miembro(store_id));
create policy tax_rates_duenos on public.tax_rates for all to authenticated
  using (privado.es_dueno(store_id)) with check (privado.es_dueno(store_id));

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
