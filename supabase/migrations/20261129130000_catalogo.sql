-- Bloque 2 · Catálogo: productos, opciones, variantes, medios, inventario y colecciones.
-- Dinero en céntimos (bigint). Toda tabla hija lleva store_id con clave foránea
-- compuesta (id, store_id): una fila nunca puede colgar de otra tienda.

-- Categorías (árbol propio y pequeño) -----------------------------------------

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (parent_id, store_id) references public.product_categories (id, store_id) on delete cascade
);

-- Medios -----------------------------------------------------------------------

create table public.media (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null default 'image' check (kind in ('image', 'video', 'model_3d', 'external_video')),
  url text not null check (url ~ '^https?://' and char_length(url) <= 2048),
  storage_path text,
  alt text not null default '' check (char_length(alt) <= 512),
  width integer,
  height integer,
  mime text,
  size_bytes bigint,
  created_at timestamptz not null default now(),
  unique (id, store_id)
);

-- Productos ----------------------------------------------------------------------

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 255),
  handle text not null check (handle ~ '^[a-z0-9]([a-z0-9-]{0,253}[a-z0-9])?$'),
  description_html text not null default '' check (char_length(description_html) <= 65535),
  status text not null default 'draft' check (status in ('active', 'draft', 'archived', 'unlisted')),
  vendor text not null default '' check (char_length(vendor) <= 255),
  product_type text not null default '' check (char_length(product_type) <= 255),
  category_id uuid,
  tags text[] not null default '{}' check (cardinality(tags) <= 250),
  seo_title text check (char_length(seo_title) <= 70),
  seo_description text check (char_length(seo_description) <= 320),
  tracks_inventory boolean not null default true,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, handle),
  foreign key (category_id, store_id) references public.product_categories (id, store_id) on delete set null (category_id)
);

create index products_store_status_idx on public.products (store_id, status, created_at desc);
create index products_tags_idx on public.products using gin (tags);

create trigger products_updated_at before update on public.products
  for each row execute function privado.tocar_updated_at();

-- Publicar: published_at se fija la primera vez que el producto pasa a activo.
create or replace function privado.fijar_publicacion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;

create trigger products_publicacion before insert or update of status on public.products
  for each row execute function privado.fijar_publicacion();

create table public.product_options (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  position integer not null default 0,
  unique (id, store_id),
  unique (product_id, name),
  foreign key (product_id, store_id) references public.products (id, store_id) on delete cascade
);

create table public.product_option_values (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  option_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  position integer not null default 0,
  unique (id, store_id),
  unique (option_id, name),
  foreign key (option_id, store_id) references public.product_options (id, store_id) on delete cascade
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  title text not null default 'Default Title' check (char_length(title) <= 255),
  sku text check (char_length(sku) <= 255),
  barcode text check (char_length(barcode) <= 255),
  price_cents bigint not null default 0 check (price_cents between 0 and 100000000000),
  compare_at_cents bigint check (compare_at_cents is null or compare_at_cents between 0 and 100000000000),
  cost_cents bigint check (cost_cents is null or cost_cents between 0 and 100000000000),
  taxable boolean not null default true,
  requires_shipping boolean not null default true,
  weight_grams integer not null default 0 check (weight_grams between 0 and 10000000),
  inventory_policy text not null default 'deny' check (inventory_policy in ('deny', 'continue')),
  position integer not null default 0,
  media_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (product_id, store_id) references public.products (id, store_id) on delete cascade,
  foreign key (media_id, store_id) references public.media (id, store_id) on delete set null (media_id)
);

create index product_variants_product_idx on public.product_variants (product_id, position);
create index product_variants_sku_idx on public.product_variants (store_id, sku) where sku is not null;

create trigger product_variants_updated_at before update on public.product_variants
  for each row execute function privado.tocar_updated_at();

create table public.variant_option_values (
  store_id uuid not null,
  variant_id uuid not null,
  option_value_id uuid not null,
  primary key (variant_id, option_value_id),
  foreign key (variant_id, store_id) references public.product_variants (id, store_id) on delete cascade,
  foreign key (option_value_id, store_id) references public.product_option_values (id, store_id) on delete cascade
);

create table public.product_media (
  store_id uuid not null,
  product_id uuid not null,
  media_id uuid not null,
  position integer not null default 0,
  primary key (product_id, media_id),
  foreign key (product_id, store_id) references public.products (id, store_id) on delete cascade,
  foreign key (media_id, store_id) references public.media (id, store_id) on delete cascade
);

-- Inventario -----------------------------------------------------------------------

create table public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  address jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, name)
);

create table public.inventory_levels (
  store_id uuid not null,
  variant_id uuid not null,
  location_id uuid not null,
  available integer not null default 0 check (available between -1000000 and 100000000),
  updated_at timestamptz not null default now(),
  primary key (variant_id, location_id),
  foreign key (variant_id, store_id) references public.product_variants (id, store_id) on delete cascade,
  foreign key (location_id, store_id) references public.inventory_locations (id, store_id) on delete cascade
);

create table public.inventory_adjustments (
  id bigint generated always as identity primary key,
  store_id uuid not null,
  variant_id uuid not null,
  location_id uuid not null,
  delta integer not null,
  reason text not null check (reason in ('manual', 'order', 'refund_restock', 'correction', 'initial')),
  order_id uuid,
  actor_id uuid,
  created_at timestamptz not null default now(),
  foreign key (variant_id, store_id) references public.product_variants (id, store_id) on delete cascade,
  foreign key (location_id, store_id) references public.inventory_locations (id, store_id) on delete cascade
);

create index inventory_adjustments_variant_idx on public.inventory_adjustments (variant_id, created_at desc);

-- Cada tienda nace con la ubicación «Principal».
create or replace function privado.crear_ubicacion_principal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inventory_locations (store_id, name) values (new.id, 'Principal');
  return new;
end $$;

create trigger stores_ubicacion_principal after insert on public.stores
  for each row execute function privado.crear_ubicacion_principal();

-- Las tiendas creadas antes de esta migración también la reciben.
insert into public.inventory_locations (store_id, name)
select s.id, 'Principal' from public.stores s
where not exists (select 1 from public.inventory_locations l where l.store_id = s.id);

-- Ajuste de existencias: fija la cantidad y deja el apunte, en una sola operación.
create or replace function public.ajustar_inventario(
  p_variante uuid, p_ubicacion uuid, p_cantidad integer, p_motivo text default 'manual'
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_tienda uuid;
  v_actual integer;
begin
  select store_id into v_tienda from public.product_variants where id = p_variante;
  if v_tienda is null or not privado.es_miembro(v_tienda) then
    raise exception 'Variante no encontrada.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.inventory_locations where id = p_ubicacion and store_id = v_tienda) then
    raise exception 'Ubicación no encontrada.' using errcode = 'P0002';
  end if;
  if p_motivo not in ('manual', 'correction', 'initial') then
    raise exception 'Motivo no válido.' using errcode = 'P0001';
  end if;

  select available into v_actual from public.inventory_levels
  where variant_id = p_variante and location_id = p_ubicacion for update;

  insert into public.inventory_levels (store_id, variant_id, location_id, available)
  values (v_tienda, p_variante, p_ubicacion, p_cantidad)
  on conflict (variant_id, location_id) do update set available = excluded.available, updated_at = now();

  if coalesce(v_actual, 0) <> p_cantidad then
    insert into public.inventory_adjustments (store_id, variant_id, location_id, delta, reason, actor_id)
    values (v_tienda, p_variante, p_ubicacion, p_cantidad - coalesce(v_actual, 0), p_motivo, (select auth.uid()));
  end if;
  return p_cantidad;
end $$;

-- Colecciones ----------------------------------------------------------------------

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 255),
  handle text not null check (handle ~ '^[a-z0-9]([a-z0-9-]{0,253}[a-z0-9])?$'),
  description_html text not null default '' check (char_length(description_html) <= 65535),
  image_media_id uuid,
  kind text not null default 'manual' check (kind in ('manual', 'smart')),
  rules_disjunctive boolean not null default false,
  sort_order text not null default 'MANUAL' check (sort_order in (
    'ALPHA_ASC', 'ALPHA_DESC', 'BEST_SELLING', 'CREATED', 'CREATED_DESC', 'MANUAL', 'PRICE_ASC', 'PRICE_DESC')),
  seo_title text check (char_length(seo_title) <= 70),
  seo_description text check (char_length(seo_description) <= 320),
  published_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, handle),
  foreign key (image_media_id, store_id) references public.media (id, store_id) on delete set null (image_media_id)
);

create trigger collections_updated_at before update on public.collections
  for each row execute function privado.tocar_updated_at();

create table public.collection_rules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  collection_id uuid not null,
  "column" text not null check ("column" in (
    'TITLE', 'TYPE', 'VENDOR', 'TAG', 'VARIANT_TITLE', 'VARIANT_PRICE', 'VARIANT_COMPARE_AT_PRICE',
    'VARIANT_WEIGHT', 'VARIANT_INVENTORY', 'IS_PRICE_REDUCED', 'PRODUCT_CATEGORY_ID',
    'PRODUCT_METAFIELD_DEFINITION', 'VARIANT_METAFIELD_DEFINITION')),
  relation text not null check (relation in (
    'EQUALS', 'NOT_EQUALS', 'STARTS_WITH', 'ENDS_WITH', 'CONTAINS', 'NOT_CONTAINS',
    'GREATER_THAN', 'LESS_THAN', 'IS_SET', 'IS_NOT_SET')),
  condition text not null default '' check (char_length(condition) <= 255),
  metafield_definition_id uuid,
  position integer not null default 0,
  foreign key (collection_id, store_id) references public.collections (id, store_id) on delete cascade,
  -- Matriz columna × relación (docs/MODELO-DATOS-Y-API.md § 3.4).
  check (
    case
      when "column" in ('TITLE', 'TYPE', 'VENDOR', 'VARIANT_TITLE')
        then relation in ('EQUALS', 'NOT_EQUALS', 'STARTS_WITH', 'ENDS_WITH', 'CONTAINS', 'NOT_CONTAINS')
      when "column" = 'TAG' then relation in ('EQUALS', 'NOT_EQUALS')
      when "column" in ('VARIANT_PRICE', 'VARIANT_WEIGHT', 'VARIANT_INVENTORY')
        then relation in ('EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN')
      when "column" = 'VARIANT_COMPARE_AT_PRICE'
        then relation in ('EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'IS_SET', 'IS_NOT_SET')
      when "column" = 'IS_PRICE_REDUCED' then relation in ('IS_SET', 'IS_NOT_SET')
      when "column" = 'PRODUCT_CATEGORY_ID' then relation = 'EQUALS'
      else true
    end
  )
);

create table public.collection_products (
  store_id uuid not null,
  collection_id uuid not null,
  product_id uuid not null,
  position integer not null default 0,
  source text not null default 'manual' check (source in ('manual', 'rule')),
  primary key (collection_id, product_id),
  foreign key (collection_id, store_id) references public.collections (id, store_id) on delete cascade,
  foreign key (product_id, store_id) references public.products (id, store_id) on delete cascade
);

create index collection_products_product_idx on public.collection_products (product_id);

-- Evaluación de reglas -----------------------------------------------------------

create or replace function privado.cumple_texto(p_valor text, p_relacion text, p_condicion text)
returns boolean language sql immutable set search_path = '' as $$
  select case p_relacion
    when 'EQUALS' then lower(coalesce(p_valor, '')) = lower(p_condicion)
    when 'NOT_EQUALS' then lower(coalesce(p_valor, '')) <> lower(p_condicion)
    when 'STARTS_WITH' then lower(coalesce(p_valor, '')) like lower(p_condicion) || '%'
    when 'ENDS_WITH' then lower(coalesce(p_valor, '')) like '%' || lower(p_condicion)
    when 'CONTAINS' then strpos(lower(coalesce(p_valor, '')), lower(p_condicion)) > 0
    when 'NOT_CONTAINS' then strpos(lower(coalesce(p_valor, '')), lower(p_condicion)) = 0
    else false
  end
$$;

create or replace function privado.cumple_numero(p_valor numeric, p_relacion text, p_condicion numeric)
returns boolean language sql immutable set search_path = '' as $$
  select case p_relacion
    when 'EQUALS' then p_valor = p_condicion
    when 'NOT_EQUALS' then p_valor is distinct from p_condicion
    when 'GREATER_THAN' then p_valor > p_condicion
    when 'LESS_THAN' then p_valor < p_condicion
    when 'IS_SET' then p_valor is not null
    when 'IS_NOT_SET' then p_valor is null
    else false
  end
$$;

-- ¿Cumple el producto una regla? Las reglas de variante se cumplen si alguna variante cumple.
-- Precios y peso de la condición en unidades (12.50 €, 250 g); se comparan en céntimos y gramos.
create or replace function privado.cumple_regla(p_producto uuid, p_columna text, p_relacion text, p_condicion text)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  p public.products%rowtype;
  v_num numeric;
begin
  select * into p from public.products where id = p_producto;
  if p_condicion ~ '^-?[0-9]+([.,][0-9]+)?$' then
    v_num := replace(p_condicion, ',', '.')::numeric;
  end if;

  return case p_columna
    when 'TITLE' then privado.cumple_texto(p.title, p_relacion, p_condicion)
    when 'TYPE' then privado.cumple_texto(p.product_type, p_relacion, p_condicion)
    when 'VENDOR' then privado.cumple_texto(p.vendor, p_relacion, p_condicion)
    when 'TAG' then case p_relacion
        when 'EQUALS' then exists (select 1 from unnest(p.tags) t where lower(t) = lower(p_condicion))
        else not exists (select 1 from unnest(p.tags) t where lower(t) = lower(p_condicion))
      end
    when 'PRODUCT_CATEGORY_ID' then p.category_id::text = p_condicion
    when 'VARIANT_TITLE' then exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and privado.cumple_texto(v.title, p_relacion, p_condicion))
    when 'VARIANT_PRICE' then v_num is not null and exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and privado.cumple_numero(v.price_cents, p_relacion, round(v_num * 100)))
    when 'VARIANT_COMPARE_AT_PRICE' then exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and privado.cumple_numero(v.compare_at_cents, p_relacion, round(coalesce(v_num, 0) * 100)))
    when 'VARIANT_WEIGHT' then v_num is not null and exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and privado.cumple_numero(v.weight_grams, p_relacion, v_num))
    when 'VARIANT_INVENTORY' then v_num is not null and exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and privado.cumple_numero(
          (select coalesce(sum(l.available), 0) from public.inventory_levels l where l.variant_id = v.id),
          p_relacion, v_num))
    when 'IS_PRICE_REDUCED' then (exists (
      select 1 from public.product_variants v where v.product_id = p.id
        and v.compare_at_cents is not null and v.compare_at_cents > v.price_cents)) = (p_relacion = 'IS_SET')
    else false  -- reglas de metacampos: bloque 3
  end;
end $$;

-- Recalcula la pertenencia por reglas de las colecciones automáticas de una tienda.
create or replace function public.recalcular_colecciones(p_tienda uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_total integer := 0;
begin
  if not privado.es_miembro(p_tienda) then
    raise exception 'Tienda no encontrada.' using errcode = 'P0002';
  end if;

  for c in select id, rules_disjunctive from public.collections where store_id = p_tienda and kind = 'smart' loop
    delete from public.collection_products where collection_id = c.id and source = 'rule';

    insert into public.collection_products (store_id, collection_id, product_id, source)
    select p_tienda, c.id, p.id, 'rule'
    from public.products p
    where p.store_id = p_tienda
      and exists (select 1 from public.collection_rules r where r.collection_id = c.id)
      and case when c.rules_disjunctive
        then exists (select 1 from public.collection_rules r where r.collection_id = c.id
                     and privado.cumple_regla(p.id, r."column", r.relation, r.condition))
        else not exists (select 1 from public.collection_rules r where r.collection_id = c.id
                         and not privado.cumple_regla(p.id, r."column", r.relation, r.condition))
      end
    on conflict (collection_id, product_id) do nothing;

    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;

-- Auditoría de catálogo (triggers: no dependen de que la app se acuerde) -----------

create or replace function privado.auditar_catalogo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_fila record;
  v_accion text := tg_argv[0] || '.' || case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end;
begin
  if tg_op = 'DELETE' then v_fila := old; else v_fila := new; end if;
  -- Al borrar la tienda entera no se registra nada (desaparece también el registro).
  if tg_op = 'DELETE' and not exists (select 1 from public.stores where id = v_fila.store_id) then
    return null;
  end if;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (v_fila.store_id, (select auth.uid()), v_accion, tg_argv[0], v_fila.id::text,
          jsonb_build_object('title', v_fila.title));
  return null;
end $$;

create trigger products_auditoria after insert or delete on public.products
  for each row execute function privado.auditar_catalogo('product');
create trigger products_auditoria_cambio after update of title, status, handle on public.products
  for each row execute function privado.auditar_catalogo('product');
create trigger collections_auditoria after insert or delete on public.collections
  for each row execute function privado.auditar_catalogo('collection');

-- Permisos y RLS --------------------------------------------------------------------

revoke all on table
  public.product_categories, public.media, public.products, public.product_options,
  public.product_option_values, public.product_variants, public.variant_option_values,
  public.product_media, public.inventory_locations, public.inventory_levels,
  public.inventory_adjustments, public.collections, public.collection_rules, public.collection_products
from anon, authenticated;

grant select, insert, update, delete on table
  public.product_categories, public.media, public.products, public.product_options,
  public.product_option_values, public.product_variants, public.variant_option_values,
  public.product_media, public.collections, public.collection_rules
to authenticated;
-- Pertenencia manual a colecciones: el panel la escribe; la de reglas, solo la función.
grant select, insert, update, delete on table public.collection_products to authenticated;
-- Existencias: lectura directa; escritura solo por ajustar_inventario (deja apunte).
grant select on table public.inventory_locations, public.inventory_levels, public.inventory_adjustments to authenticated;
grant insert, update on table public.inventory_locations to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'product_categories', 'media', 'products', 'product_options', 'product_option_values',
    'product_variants', 'variant_option_values', 'product_media', 'inventory_locations',
    'inventory_levels', 'inventory_adjustments', 'collections', 'collection_rules', 'collection_products'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id))',
      t || '_miembros', t);
  end loop;
end $$;

-- Las filas que pone una regla no se tocan desde el panel.
create policy collection_products_solo_manual_escribe on public.collection_products
  as restrictive for insert to authenticated with check (source = 'manual');
create policy collection_products_solo_manual_borra on public.collection_products
  as restrictive for delete to authenticated using (source = 'manual');

revoke all on function public.ajustar_inventario(uuid, uuid, integer, text) from public, anon;
revoke all on function public.recalcular_colecciones(uuid) from public, anon;
grant execute on function public.ajustar_inventario(uuid, uuid, integer, text) to authenticated;
grant execute on function public.recalcular_colecciones(uuid) to authenticated;

-- Higiene: las funciones del esquema privado no son ejecutables por cualquiera.
revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid) to authenticated;
alter default privileges in schema privado revoke execute on functions from public;
