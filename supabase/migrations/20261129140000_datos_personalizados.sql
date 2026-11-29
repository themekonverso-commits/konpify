-- Bloque 3 · Datos personalizados: metacampos y metaobjetos.
-- El valor de un metacampo es siempre texto serializado (como en la API de
-- referencia); la validación por tipo vive en src/lib/metacampos/tipos.ts.
-- Aquí se fija la lista de tipos, la integridad del dueño y el aislamiento.

create or replace function privado.tipo_metacampo_valido(p_tipo text)
returns boolean language sql immutable set search_path = '' as $$
  select p_tipo in (
    'single_line_text_field', 'multi_line_text_field', 'rich_text_field',
    'number_integer', 'number_decimal', 'boolean', 'date', 'date_time',
    'color', 'url', 'json', 'rating', 'money',
    'file_reference', 'product_reference', 'collection_reference', 'variant_reference', 'metaobject_reference',
    'list.single_line_text_field', 'list.number_integer', 'list.number_decimal', 'list.date',
    'list.color', 'list.url', 'list.file_reference', 'list.product_reference',
    'list.collection_reference', 'list.variant_reference', 'list.metaobject_reference'
  )
$$;

-- Definiciones de metacampos --------------------------------------------------

create table public.metafield_definitions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_type text not null check (owner_type in ('PRODUCT', 'PRODUCTVARIANT', 'COLLECTION', 'CUSTOMER', 'ORDER')),
  namespace text not null default 'custom' check (namespace ~ '^[a-z0-9_-]{2,64}$'),
  key text not null check (key ~ '^[a-z0-9_-]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  type text not null check (privado.tipo_metacampo_valido(type)),
  validations jsonb not null default '{}' check (jsonb_typeof(validations) = 'object'),
  pinned_position integer,
  use_as_collection_condition boolean not null default false,
  storefront_access boolean not null default true,
  admin_filterable boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, owner_type, namespace, key),
  -- Solo productos y variantes pueden ser condición de colección.
  check (not use_as_collection_condition or owner_type in ('PRODUCT', 'PRODUCTVARIANT'))
);

create trigger metafield_definitions_updated_at before update on public.metafield_definitions
  for each row execute function privado.tocar_updated_at();

-- El tipo, el dueño y el identificador no cambian una vez creada la definición
-- (cambiarlos dejaría valores guardados con otro formato).
create or replace function privado.definicion_inmutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.type <> old.type or new.owner_type <> old.owner_type or new.namespace <> old.namespace or new.key <> old.key then
    raise exception 'El tipo y el identificador de una definición no se pueden cambiar.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger metafield_definitions_inmutable before update on public.metafield_definitions
  for each row execute function privado.definicion_inmutable();

-- Valores ------------------------------------------------------------------------

create table public.metafields (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  definition_id uuid not null,
  owner_type text not null,
  owner_id uuid not null,
  namespace text not null,
  key text not null,
  type text not null,
  value text not null check (char_length(value) <= 65535),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_type, owner_id, namespace, key),
  foreign key (definition_id, store_id) references public.metafield_definitions (id, store_id) on delete cascade
);

create index metafields_definicion_idx on public.metafields (definition_id);
create index metafields_dueno_idx on public.metafields (owner_id);

create trigger metafields_updated_at before update on public.metafields
  for each row execute function privado.tocar_updated_at();

-- Coherencia: namespace, key, tipo y dueño salen de la definición, y el dueño
-- existe en la misma tienda. Así un valor nunca contradice su definición.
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
    -- Clientes y pedidos llegan en los bloques 5 y 7; su comprobación se añade allí.
    else true
  end;
  if not v_existe then
    raise exception 'El recurso al que pertenece el metacampo no existe en esta tienda.' using errcode = 'P0002';
  end if;
  return new;
end $$;

create trigger metafields_coherencia before insert or update on public.metafields
  for each row execute function privado.coherencia_metacampo();

-- Al borrar el dueño se borran sus metacampos (el dueño es polimórfico: sin FK).
create or replace function privado.borrar_metacampos_del_dueno()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.metafields where owner_type = tg_argv[0] and owner_id = old.id;
  return null;
end $$;

create trigger products_borrar_metacampos after delete on public.products
  for each row execute function privado.borrar_metacampos_del_dueno('PRODUCT');
create trigger product_variants_borrar_metacampos after delete on public.product_variants
  for each row execute function privado.borrar_metacampos_del_dueno('PRODUCTVARIANT');
create trigger collections_borrar_metacampos after delete on public.collections
  for each row execute function privado.borrar_metacampos_del_dueno('COLLECTION');

-- Metaobjetos ----------------------------------------------------------------------

create table public.metaobject_definitions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  type text not null check (type ~ '^[a-z0-9_-]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  display_name_key text,
  storefront_access boolean not null default true,
  publishable boolean not null default true,
  renderable_seo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, type)
);

create trigger metaobject_definitions_updated_at before update on public.metaobject_definitions
  for each row execute function privado.tocar_updated_at();

create table public.metaobject_field_definitions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  definition_id uuid not null,
  key text not null check (key ~ '^[a-z0-9_-]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  type text not null check (privado.tipo_metacampo_valido(type)),
  required boolean not null default false,
  validations jsonb not null default '{}' check (jsonb_typeof(validations) = 'object'),
  position integer not null default 0,
  unique (definition_id, key),
  foreign key (definition_id, store_id) references public.metaobject_definitions (id, store_id) on delete cascade
);

create table public.metaobjects (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  definition_id uuid not null,
  handle text not null check (handle ~ '^[a-z0-9]([a-z0-9-]{0,253}[a-z0-9])?$'),
  status text not null default 'active' check (status in ('active', 'draft')),
  display_name text not null default '' check (char_length(display_name) <= 255),
  "values" jsonb not null default '{}' check (jsonb_typeof("values") = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (definition_id, handle),
  foreign key (definition_id, store_id) references public.metaobject_definitions (id, store_id) on delete cascade
);

create index metaobjects_valores_idx on public.metaobjects using gin ("values");

create trigger metaobjects_updated_at before update on public.metaobjects
  for each row execute function privado.tocar_updated_at();

-- Reglas de colección por metacampo --------------------------------------------

create or replace function privado.cumple_regla_metacampo(p_producto uuid, p_definicion uuid, p_relacion text, p_condicion text)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  d public.metafield_definitions%rowtype;
  v_num numeric;
begin
  select * into d from public.metafield_definitions where id = p_definicion and use_as_collection_condition;
  if d.id is null then return false; end if;
  if p_condicion ~ '^-?[0-9]+([.,][0-9]+)?$' then
    v_num := replace(p_condicion, ',', '.')::numeric;
  end if;

  return exists (
    select 1 from public.metafields m
    where m.definition_id = d.id
      and (
        (d.owner_type = 'PRODUCT' and m.owner_id = p_producto)
        or (d.owner_type = 'PRODUCTVARIANT' and m.owner_id in (select id from public.product_variants where product_id = p_producto))
      )
      and case
        when d.type in ('number_integer', 'number_decimal') then
          v_num is not null and m.value ~ '^-?[0-9]+(\.[0-9]+)?$' and privado.cumple_numero(m.value::numeric, p_relacion, v_num)
        when d.type = 'boolean' then lower(m.value) = lower(p_condicion) and p_relacion = 'EQUALS'
        else privado.cumple_texto(m.value, p_relacion, p_condicion)
      end
  );
end $$;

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
        then exists (select 1 from public.collection_rules r where r.collection_id = c.id and privado.regla_se_cumple(p.id, r))
        else not exists (select 1 from public.collection_rules r where r.collection_id = c.id and not privado.regla_se_cumple(p.id, r))
      end
    on conflict (collection_id, product_id) do nothing;

    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;

create or replace function privado.regla_se_cumple(p_producto uuid, r public.collection_rules)
returns boolean language sql stable set search_path = '' as $$
  select case
    when r."column" in ('PRODUCT_METAFIELD_DEFINITION', 'VARIANT_METAFIELD_DEFINITION')
      then privado.cumple_regla_metacampo(p_producto, r.metafield_definition_id, r.relation, r.condition)
    else privado.cumple_regla(p_producto, r."column", r.relation, r.condition)
  end
$$;

alter table public.collection_rules
  add constraint collection_rules_metacampo_fk
  foreign key (metafield_definition_id) references public.metafield_definitions (id) on delete cascade;
alter table public.collection_rules
  add constraint collection_rules_metacampo_obligatorio
  check (("column" in ('PRODUCT_METAFIELD_DEFINITION', 'VARIANT_METAFIELD_DEFINITION')) = (metafield_definition_id is not null));

-- Permisos y RLS --------------------------------------------------------------------

revoke all on table public.metafield_definitions, public.metafields, public.metaobject_definitions,
  public.metaobject_field_definitions, public.metaobjects from anon, authenticated;

grant select, insert, update, delete on table public.metafield_definitions, public.metafields,
  public.metaobject_definitions, public.metaobject_field_definitions, public.metaobjects to authenticated;

do $$
declare t text;
begin
  foreach t in array array['metafield_definitions', 'metafields', 'metaobject_definitions', 'metaobject_field_definitions', 'metaobjects'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id))',
      t || '_miembros', t);
  end loop;
end $$;

-- Auditoría de definiciones (cambian lo que ve la tienda externa).
create or replace function privado.auditar_definicion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_fila record;
begin
  if tg_op = 'DELETE' then v_fila := old; else v_fila := new; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.stores where id = v_fila.store_id) then return null; end if;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (v_fila.store_id, (select auth.uid()),
          tg_argv[0] || '.' || lower(tg_op), tg_argv[0], v_fila.id::text, jsonb_build_object('name', v_fila.name));
  return null;
end $$;

create trigger metafield_definitions_auditoria after insert or update or delete on public.metafield_definitions
  for each row execute function privado.auditar_definicion('metafield_definition');
create trigger metaobject_definitions_auditoria after insert or update or delete on public.metaobject_definitions
  for each row execute function privado.auditar_definicion('metaobject_definition');

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid) to authenticated;
-- La usan los CHECK de tipo, que se evalúan con el rol de quien escribe.
grant execute on function privado.tipo_metacampo_valido(text) to authenticated;
