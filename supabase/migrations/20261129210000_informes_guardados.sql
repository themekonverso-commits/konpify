-- Estadísticas · fase D · Informes guardados, fijados y última visualización.
--
-- · saved_reports: informes propios de la tienda (los comparte todo el equipo). La definición es
--   el estado de la pantalla (conjunto, métricas, dimensiones, filtros, rango, vista) en jsonb; el
--   servidor la valida contra el registro cerrado antes de guardarla y al ejecutarla, así que aquí
--   solo se acota su forma y su tamaño.
-- · report_preferences: lo de cada persona: qué informes tiene fijados y cuándo vio cada uno por
--   última vez. La clave es el identificador del informe predefinido o el id del guardado.

create table public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and octet_length(definition::text) <= 16384),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);

create index saved_reports_tienda_idx on public.saved_reports (store_id, name);
create trigger saved_reports_updated_at before update on public.saved_reports
  for each row execute function privado.tocar_updated_at();

create table public.report_preferences (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  report_key text not null check (report_key ~ '^[a-z0-9-]{1,80}$'),
  pinned boolean not null default false,
  last_viewed_at timestamptz,
  primary key (user_id, store_id, report_key)
);

-- Al borrar un informe guardado, sus preferencias (de todo el equipo) se van con él.
create or replace function privado.borrar_preferencias_informe()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.report_preferences where store_id = old.store_id and report_key = old.id::text;
  return old;
end $$;
create trigger saved_reports_borrar_preferencias after delete on public.saved_reports
  for each row execute function privado.borrar_preferencias_informe();

-- Registra que la persona ha abierto un informe (crea la fila si hace falta). Un informe guardado
-- tiene que existir en la tienda; uno predefinido lo valida el servidor por su lista cerrada.
create or replace function public.registrar_vista_informe(p_tienda uuid, p_clave text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_clave ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and not exists (select 1 from public.saved_reports where id = p_clave::uuid and store_id = p_tienda) then
    raise exception 'Informe no encontrado.' using errcode = 'P0002';
  end if;
  insert into public.report_preferences (user_id, store_id, report_key, last_viewed_at)
  values ((select auth.uid()), p_tienda, p_clave, now())
  on conflict (user_id, store_id, report_key) do update set last_viewed_at = excluded.last_viewed_at;
end $$;

create or replace function public.fijar_informe(p_tienda uuid, p_clave text, p_fijado boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_clave ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and not exists (select 1 from public.saved_reports where id = p_clave::uuid and store_id = p_tienda) then
    raise exception 'Informe no encontrado.' using errcode = 'P0002';
  end if;
  insert into public.report_preferences (user_id, store_id, report_key, pinned)
  values ((select auth.uid()), p_tienda, p_clave, p_fijado)
  on conflict (user_id, store_id, report_key) do update set pinned = excluded.pinned;
end $$;

-- Permisos ------------------------------------------------------------------------------

revoke all on table public.saved_reports, public.report_preferences from anon, authenticated;

grant select on public.saved_reports to authenticated;
grant insert (store_id, name, description, definition) on public.saved_reports to authenticated;
grant update (name, description, definition) on public.saved_reports to authenticated;
grant delete on public.saved_reports to authenticated;
alter table public.saved_reports enable row level security;
create policy saved_reports_miembros_leen on public.saved_reports for select to authenticated using (privado.es_miembro(store_id));
create policy saved_reports_miembros_crean on public.saved_reports for insert to authenticated
  with check (privado.es_miembro(store_id) and created_by = (select auth.uid()));
create policy saved_reports_miembros_editan on public.saved_reports for update to authenticated
  using (privado.es_miembro(store_id)) with check (privado.es_miembro(store_id));
create policy saved_reports_miembros_borran on public.saved_reports for delete to authenticated using (privado.es_miembro(store_id));

-- Las preferencias solo se escriben con las dos funciones de arriba; cada persona lee las suyas.
grant select on public.report_preferences to authenticated;
alter table public.report_preferences enable row level security;
create policy report_preferences_propias on public.report_preferences for select to authenticated
  using (user_id = (select auth.uid()) and privado.es_miembro(store_id));

revoke all on function public.registrar_vista_informe(uuid, text), public.fijar_informe(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.registrar_vista_informe(uuid, text), public.fijar_informe(uuid, text, boolean) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
