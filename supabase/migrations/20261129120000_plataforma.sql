-- Bloque 1 · Plataforma: tiendas, miembros, claves de API y registro de auditoría.
-- Reglas:
--   * RLS en todas las tablas. Nada se lee ni se escribe sin pertenecer a la tienda.
--   * Se quitan los permisos por defecto de Supabase y se conceden columna a columna.
--   * Las escrituras sensibles (crear tienda, claves) van por funciones que
--     comprueban permisos y dejan registro en audit_log.

create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

create or replace function privado.tocar_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Tiendas --------------------------------------------------------------------

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  locale text not null default 'es-ES' check (char_length(locale) between 2 and 12),
  timezone text not null default 'Europe/Madrid' check (char_length(timezone) between 3 and 64),
  order_prefix text not null default '#' check (char_length(order_prefix) <= 10),
  next_order_number integer not null default 1001 check (next_order_number > 0),
  taxes_included boolean not null default true,
  allowed_origins text[] not null default '{}' check (cardinality(allowed_origins) <= 10),
  public_domain text check (public_domain is null or char_length(public_domain) <= 253),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger stores_updated_at before update on public.stores
  for each row execute function privado.tocar_updated_at();

-- Miembros -------------------------------------------------------------------

create table public.store_members (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);

create index store_members_user_id_idx on public.store_members (user_id);

-- Funciones de permiso (security definer: evitan la recursión de RLS).
create or replace function privado.es_miembro(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store and m.user_id = (select auth.uid())
  )
$$;

create or replace function privado.es_dueno(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store and m.user_id = (select auth.uid()) and m.role = 'owner'
  )
$$;

revoke all on function privado.es_miembro(uuid), privado.es_dueno(uuid) from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid) to authenticated;

-- Claves de API --------------------------------------------------------------

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null check (kind in ('read', 'server')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  prefix text not null check (prefix ~ '^kp_(read|srv)_[A-Za-z0-9_-]{4,8}$'),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index api_keys_store_id_idx on public.api_keys (store_id);

-- Auditoría ------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  resource text not null,
  resource_id text,
  diff jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index audit_log_store_created_idx on public.audit_log (store_id, created_at desc);

-- Permisos: fuera los de Supabase por defecto, dentro solo lo necesario -------

revoke all on table public.stores, public.store_members, public.api_keys, public.audit_log
  from anon, authenticated;

grant select on table public.stores to authenticated;
grant update (name, currency, locale, timezone, order_prefix, taxes_included, allowed_origins, public_domain)
  on table public.stores to authenticated;
grant select on table public.store_members to authenticated;
-- key_hash no se concede: ni el dueño puede leer el hash desde el cliente.
grant select (id, store_id, kind, name, prefix, scopes, created_by, last_used_at, revoked_at, created_at)
  on table public.api_keys to authenticated;
grant select on table public.audit_log to authenticated;

alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.api_keys enable row level security;
alter table public.audit_log enable row level security;

create policy stores_miembros_leen on public.stores
  for select to authenticated using (privado.es_miembro(id));
create policy stores_duenos_editan on public.stores
  for update to authenticated using (privado.es_dueno(id)) with check (privado.es_dueno(id));

create policy store_members_miembros_leen on public.store_members
  for select to authenticated using (privado.es_miembro(store_id));

create policy api_keys_duenos_leen on public.api_keys
  for select to authenticated using (privado.es_dueno(store_id));

create policy audit_log_duenos_leen on public.audit_log
  for select to authenticated using (privado.es_dueno(store_id));

-- Funciones de escritura -----------------------------------------------------

create or replace function public.crear_tienda(p_nombre text, p_slug text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_tienda uuid;
begin
  if v_usuario is null then
    raise exception 'Hace falta iniciar sesión.' using errcode = '42501';
  end if;
  if (select count(*) from public.store_members where user_id = v_usuario and role = 'owner') >= 10 then
    raise exception 'Has llegado al máximo de 10 tiendas.' using errcode = 'P0001';
  end if;

  insert into public.stores (name, slug)
  values (btrim(p_nombre), lower(btrim(p_slug)))
  returning id into v_tienda;

  insert into public.store_members (store_id, user_id, role) values (v_tienda, v_usuario, 'owner');

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (v_tienda, v_usuario, 'store.create', 'store', v_tienda::text,
          jsonb_build_object('name', btrim(p_nombre), 'slug', lower(btrim(p_slug))));

  return v_tienda;
end $$;

create or replace function public.crear_clave_api(
  p_tienda uuid, p_tipo text, p_nombre text, p_prefijo text, p_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_clave uuid;
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda gestiona las claves.' using errcode = '42501';
  end if;
  if (select count(*) from public.api_keys where store_id = p_tienda and revoked_at is null) >= 20 then
    raise exception 'Máximo 20 claves activas por tienda. Revoca alguna antes.' using errcode = 'P0001';
  end if;

  insert into public.api_keys (store_id, kind, name, prefix, key_hash, scopes, created_by)
  values (
    p_tienda, p_tipo, btrim(p_nombre), p_prefijo, p_hash,
    case p_tipo
      when 'read' then array['catalog:read', 'events:write']
      else array['checkouts:write', 'orders:read', 'customers:write']
    end,
    v_usuario
  )
  returning id into v_clave;

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, v_usuario, 'api_key.create', 'api_key', v_clave::text,
          jsonb_build_object('kind', p_tipo, 'name', btrim(p_nombre), 'prefix', p_prefijo));

  return v_clave;
end $$;

create or replace function public.revocar_clave_api(p_clave uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_tienda uuid;
  v_prefijo text;
begin
  select store_id, prefix into v_tienda, v_prefijo
  from public.api_keys where id = p_clave and revoked_at is null;

  if v_tienda is null or not privado.es_dueno(v_tienda) then
    raise exception 'Clave no encontrada.' using errcode = 'P0002';
  end if;

  update public.api_keys set revoked_at = now() where id = p_clave;

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (v_tienda, v_usuario, 'api_key.revoke', 'api_key', p_clave::text,
          jsonb_build_object('prefix', v_prefijo));
end $$;

revoke all on function public.crear_tienda(text, text) from public, anon;
revoke all on function public.crear_clave_api(uuid, text, text, text, text) from public, anon;
revoke all on function public.revocar_clave_api(uuid) from public, anon;
grant execute on function public.crear_tienda(text, text) to authenticated;
grant execute on function public.crear_clave_api(uuid, text, text, text, text) to authenticated;
grant execute on function public.revocar_clave_api(uuid) to authenticated;
