-- Bloque 4 · API pública de lectura y webhooks de salida.
--
-- La API de la tienda (clave kp_read_…) consulta como rol `anon` con la tienda
-- de la clave en los claims ({"kp_store": "<uuid>"}). Estas políticas, y no el
-- código de cada endpoint, deciden qué se ve: solo lo publicado de esa tienda.

create or replace function privado.tienda_api()
returns uuid language sql stable set search_path = '' as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'kp_store', '')::uuid
$$;

grant usage on schema privado to anon;
grant execute on function privado.tienda_api() to anon;

-- Verificación de claves -----------------------------------------------------------

create or replace function public.verificar_clave_api(p_hash text)
returns table (store_id uuid, kind text, scopes text[], allowed_origins text[], currency text, locale text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_hash !~ '^[0-9a-f]{64}$' then return; end if;
  select k.id into v_id from public.api_keys k where k.key_hash = p_hash and k.revoked_at is null;
  if v_id is null then return; end if;
  -- Último uso, como mucho una escritura por minuto y clave.
  update public.api_keys set last_used_at = now()
  where id = v_id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return query
    select k.store_id, k.kind, k.scopes, s.allowed_origins, s.currency, s.locale
    from public.api_keys k join public.stores s on s.id = k.store_id
    where k.id = v_id;
end $$;

revoke all on function public.verificar_clave_api(text) from public;
grant execute on function public.verificar_clave_api(text) to anon, authenticated;

-- Lectura pública: permisos columna a columna (nada de costes ni contadores) -----

grant select (id, name, slug, currency, locale, timezone, taxes_included, public_domain) on public.stores to anon;
grant select (id, store_id, title, handle, description_html, status, vendor, product_type, tags,
  seo_title, seo_description, tracks_inventory, published_at, created_at, updated_at) on public.products to anon;
grant select (id, store_id, product_id, title, sku, barcode, price_cents, compare_at_cents, taxable,
  requires_shipping, weight_grams, inventory_policy, position, media_id) on public.product_variants to anon;
grant select on public.product_options, public.product_option_values, public.variant_option_values,
  public.media, public.product_media, public.inventory_levels to anon;
grant select (id, store_id, title, handle, description_html, image_media_id, kind, sort_order,
  seo_title, seo_description, published_at, created_at, updated_at) on public.collections to anon;
grant select (store_id, collection_id, product_id, position) on public.collection_products to anon;
grant select (id, store_id, owner_type, namespace, key, name, description, type, storefront_access)
  on public.metafield_definitions to anon;
grant select (id, store_id, definition_id, owner_type, owner_id, namespace, key, type, value) on public.metafields to anon;
grant select (id, store_id, type, name, description, display_name_key, storefront_access, publishable)
  on public.metaobject_definitions to anon;
grant select (id, store_id, definition_id, key, name, type, position) on public.metaobject_field_definitions to anon;
grant select (id, store_id, definition_id, handle, status, display_name, "values", updated_at) on public.metaobjects to anon;

-- Productos visibles: activos, u ocultos (solo se piden por handle; los listados los excluyen en la consulta).
create or replace function privado.producto_publico(p_producto uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.products p
    where p.id = p_producto and p.store_id = privado.tienda_api() and p.status in ('active', 'unlisted')
  )
$$;

create or replace function privado.definicion_metaobjeto_publica(p_definicion uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.metaobject_definitions d
    where d.id = p_definicion and d.store_id = privado.tienda_api() and d.storefront_access
  )
$$;

grant execute on function privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;

create policy stores_api on public.stores for select to anon using (id = privado.tienda_api());
create policy products_api on public.products for select to anon
  using (store_id = privado.tienda_api() and status in ('active', 'unlisted'));
create policy product_variants_api on public.product_variants for select to anon
  using (store_id = privado.tienda_api() and privado.producto_publico(product_id));
create policy product_options_api on public.product_options for select to anon
  using (store_id = privado.tienda_api() and privado.producto_publico(product_id));
create policy product_option_values_api on public.product_option_values for select to anon
  using (store_id = privado.tienda_api());
create policy variant_option_values_api on public.variant_option_values for select to anon
  using (store_id = privado.tienda_api());
create policy media_api on public.media for select to anon using (store_id = privado.tienda_api());
create policy product_media_api on public.product_media for select to anon
  using (store_id = privado.tienda_api() and privado.producto_publico(product_id));
create policy inventory_levels_api on public.inventory_levels for select to anon using (store_id = privado.tienda_api());
create policy collections_api on public.collections for select to anon
  using (store_id = privado.tienda_api() and published_at is not null and published_at <= now());
create policy collection_products_api on public.collection_products for select to anon
  using (store_id = privado.tienda_api() and privado.producto_publico(product_id));
create policy metafield_definitions_api on public.metafield_definitions for select to anon
  using (store_id = privado.tienda_api() and storefront_access);
create policy metafields_api on public.metafields for select to anon
  using (store_id = privado.tienda_api() and exists (
    select 1 from public.metafield_definitions d where d.id = definition_id and d.storefront_access));
create policy metaobject_definitions_api on public.metaobject_definitions for select to anon
  using (store_id = privado.tienda_api() and storefront_access);
create policy metaobject_field_definitions_api on public.metaobject_field_definitions for select to anon
  using (store_id = privado.tienda_api() and privado.definicion_metaobjeto_publica(definition_id));
create policy metaobjects_api on public.metaobjects for select to anon
  using (store_id = privado.tienda_api() and status = 'active' and privado.definicion_metaobjeto_publica(definition_id));

-- Webhooks de salida ---------------------------------------------------------------

create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  url text not null check (url ~ '^https?://' and char_length(url) <= 2048),
  secret_enc text not null,
  topics text[] not null check (cardinality(topics) between 1 and 30),
  active boolean not null default true,
  failing_since timestamptz,
  created_at timestamptz not null default now(),
  unique (id, store_id)
);

create table public.webhook_deliveries (
  id bigint generated always as identity primary key,
  store_id uuid not null,
  endpoint_id uuid not null,
  topic text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_status_code integer,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  foreign key (endpoint_id, store_id) references public.webhook_endpoints (id, store_id) on delete cascade
);

create index webhook_deliveries_pendientes_idx on public.webhook_deliveries (next_attempt_at) where status = 'pending';
create index webhook_deliveries_endpoint_idx on public.webhook_deliveries (endpoint_id, created_at desc);

-- Encola un aviso para cada endpoint activo suscrito al tema. Carga mínima: sin datos personales.
create or replace function privado.encolar_webhook(p_tienda uuid, p_tema text, p_carga jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.webhook_deliveries (store_id, endpoint_id, topic, payload)
  select e.store_id, e.id, p_tema, p_carga || jsonb_build_object('topic', p_tema, 'store_id', p_tienda, 'occurred_at', now())
  from public.webhook_endpoints e
  where e.store_id = p_tienda and e.active and p_tema = any(e.topics)
    -- Un solo aviso pendiente por recurso y tema (guardar un producto toca varias filas).
    and not exists (
      select 1 from public.webhook_deliveries d
      where d.endpoint_id = e.id and d.status = 'pending' and d.attempts = 0
        and d.topic = p_tema and d.payload ->> 'id' = p_carga ->> 'id'
    );
end $$;

create or replace function privado.webhook_por_cambio()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_fila record;
  v_accion text := case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end;
begin
  if tg_op = 'DELETE' then v_fila := old; else v_fila := new; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.stores where id = v_fila.store_id) then return null; end if;
  perform privado.encolar_webhook(
    v_fila.store_id,
    tg_argv[0] || '/' || v_accion,
    jsonb_strip_nulls(jsonb_build_object('id', v_fila.id, 'handle', to_jsonb(v_fila) ->> 'handle', 'type', to_jsonb(v_fila) ->> 'type'))
  );
  return null;
end $$;

create trigger products_webhook after insert or update or delete on public.products
  for each row execute function privado.webhook_por_cambio('products');
create trigger collections_webhook after insert or update or delete on public.collections
  for each row execute function privado.webhook_por_cambio('collections');
create trigger metaobjects_webhook after insert or update or delete on public.metaobjects
  for each row execute function privado.webhook_por_cambio('metaobjects');
create trigger metafield_definitions_webhook after insert or update or delete on public.metafield_definitions
  for each row execute function privado.webhook_por_cambio('metafield_definitions');

-- Cambios en variantes, precios o existencias se avisan como products/update.
create or replace function privado.webhook_por_variante()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_fila record;
  v_producto uuid;
begin
  if tg_op = 'DELETE' then v_fila := old; else v_fila := new; end if;
  if tg_table_name = 'inventory_levels' then
    select product_id into v_producto from public.product_variants where id = v_fila.variant_id;
  else
    v_producto := v_fila.product_id;
  end if;
  if v_producto is null or not exists (select 1 from public.products where id = v_producto) then return null; end if;
  perform privado.encolar_webhook(v_fila.store_id, 'products/update',
    jsonb_build_object('id', v_producto, 'handle', (select handle from public.products where id = v_producto)));
  return null;
end $$;

create trigger product_variants_webhook after insert or update or delete on public.product_variants
  for each row execute function privado.webhook_por_variante();
create trigger inventory_levels_webhook after insert or update on public.inventory_levels
  for each row execute function privado.webhook_por_variante();

revoke all on table public.webhook_endpoints, public.webhook_deliveries from anon, authenticated;
grant select (id, store_id, url, topics, active, failing_since, created_at) on public.webhook_endpoints to authenticated;
grant insert (store_id, url, secret_enc, topics), update (url, topics, active), delete on public.webhook_endpoints to authenticated;
grant select (id, store_id, endpoint_id, topic, status, attempts, last_status_code, last_error, created_at, delivered_at)
  on public.webhook_deliveries to authenticated;

alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
create policy webhook_endpoints_duenos on public.webhook_endpoints for all to authenticated
  using (privado.es_dueno(store_id)) with check (privado.es_dueno(store_id));
create policy webhook_deliveries_duenos on public.webhook_deliveries for select to authenticated
  using (privado.es_dueno(store_id));

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
