-- Sonido propio para los avisos de pedido, por tienda.
--
-- El dueño sube un MP3 en Configuración › Notificaciones y suena en todos los ordenadores y en la
-- app de escritorio de su equipo, entero (dura lo que dure el archivo). Sin archivo, suena el de
-- Konpify (public/sonidos/pedido.mp3). El volumen y el encendido siguen siendo de cada ordenador.
--
-- El archivo se guarda en la propia base de datos (bytea): son pocos KB por tienda y así no hace
-- falta otro servicio de almacenamiento. Tope de 2 MB (unos 2 minutos a 128 kbps).

create table public.store_order_sounds (
  store_id uuid primary key references public.stores (id) on delete cascade,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 160),
  mime text not null default 'audio/mpeg' check (mime = 'audio/mpeg'),
  size_bytes integer not null check (size_bytes between 1 and 2097152),
  duration_ms integer check (duration_ms between 1 and 3600000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  data bytea not null,
  uploaded_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (octet_length(data) = size_bytes)
);

alter table public.store_order_sounds enable row level security;
revoke all on table public.store_order_sounds from anon, authenticated;
-- Todo el equipo lo lee (tiene que poder reproducirlo); solo se escribe con las funciones de abajo.
grant select on public.store_order_sounds to authenticated;
create policy store_order_sounds_miembros on public.store_order_sounds for select to authenticated
  using (privado.es_miembro(store_id));

-- ¿Parece un MP3? Etiqueta ID3 al principio o una cabecera de trama MPEG audio (11 bits de sincronía,
-- versión y capa válidas). No decodifica el archivo: el navegador lo comprueba al subirlo.
create or replace function privado.parece_mp3(p_datos bytea)
returns boolean language sql immutable set search_path = '' as $$
  select octet_length(p_datos) >= 4 and (
    substring(p_datos from 1 for 3) = '\x494433'::bytea
    or (get_byte(p_datos, 0) = 255 and (get_byte(p_datos, 1) & 224) = 224
        and (get_byte(p_datos, 1) & 24) <> 8 and (get_byte(p_datos, 1) & 6) <> 0)
  )
$$;

create or replace function public.guardar_sonido_pedido(p_tienda uuid, p_nombre text, p_datos bytea, p_duracion_ms integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_sha text;
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda cambia el sonido de los pedidos.' using errcode = '42501';
  end if;
  if p_datos is null or octet_length(p_datos) = 0 then
    raise exception 'El archivo está vacío.' using errcode = 'P0001';
  end if;
  if octet_length(p_datos) > 2097152 then
    raise exception 'El archivo pesa más de 2 MB.' using errcode = 'P0001';
  end if;
  if not privado.parece_mp3(p_datos) then
    raise exception 'El archivo no es un MP3.' using errcode = 'P0001';
  end if;
  v_sha := encode(sha256(p_datos), 'hex');
  insert into public.store_order_sounds (store_id, file_name, size_bytes, duration_ms, sha256, data, uploaded_by)
  values (p_tienda, left(btrim(coalesce(nullif(btrim(p_nombre), ''), 'sonido.mp3')), 160), octet_length(p_datos),
    nullif(least(greatest(coalesce(p_duracion_ms, 0), 0), 3600000), 0), v_sha, p_datos, (select auth.uid()))
  on conflict (store_id) do update set file_name = excluded.file_name, size_bytes = excluded.size_bytes,
    duration_ms = excluded.duration_ms, sha256 = excluded.sha256, data = excluded.data,
    uploaded_by = excluded.uploaded_by, updated_at = now();
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), 'notifications.sound_upload', 'store_order_sound', p_tienda::text,
    jsonb_build_object('file_name', p_nombre, 'size_bytes', octet_length(p_datos), 'sha256', v_sha));
  return v_sha;
end $$;

create or replace function public.quitar_sonido_pedido(p_tienda uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda cambia el sonido de los pedidos.' using errcode = '42501';
  end if;
  delete from public.store_order_sounds where store_id = p_tienda;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id)
  values (p_tienda, (select auth.uid()), 'notifications.sound_reset', 'store_order_sound', p_tienda::text);
end $$;

revoke all on function privado.parece_mp3(bytea) from public;
grant execute on function privado.parece_mp3(bytea) to authenticated;
revoke all on function public.guardar_sonido_pedido(uuid, text, bytea, integer), public.quitar_sonido_pedido(uuid)
  from public, anon, authenticated;
grant execute on function public.guardar_sonido_pedido(uuid, text, bytea, integer), public.quitar_sonido_pedido(uuid)
  to authenticated;
