-- Imágenes subidas a Konpify (de momento, por el MCP con `subir_imagen`).
--
-- Producción usa Neon, sin almacenamiento de archivos: la imagen se guarda en la base de datos,
-- igual que el sonido de pedidos, y Konpify la sirve en /api/medios/<id>.<ext> con caché de un año
-- (la URL no cambia nunca: un archivo nuevo tiene otro id). Esa URL es la que se usa luego en el
-- producto (p. ej. en la columna «Image Src» del CSV). Si algún día se pasa a R2, basta con copiar
-- los archivos y redirigir esa ruta.
--   * Solo webp, png o jpg, de hasta 2 MB, comprobados por su cabecera (no por la extensión).
--   * El mismo archivo dos veces en la misma tienda devuelve el mismo id.
--   * Tope por tienda: 1000 archivos y 200 MB, para no llenar la base de datos.

create table public.uploaded_files (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  mime text not null check (mime in ('image/webp', 'image/png', 'image/jpeg')),
  bytes bytea not null check (octet_length(bytes) between 1 and 2097152),
  size_bytes integer not null,
  width integer check (width is null or width between 1 and 20000),
  height integer check (height is null or height between 1 and 20000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (store_id, sha256)
);

alter table public.uploaded_files enable row level security;
-- Sin políticas ni permisos: el contenido lo sirve la ruta pública con el rol del servidor, y se
-- escribe solo con public.subir_archivo.
revoke all on public.uploaded_files from anon, authenticated;

create or replace function privado.tipo_imagen(p_bytes bytea)
returns text language sql immutable set search_path = '' as $$
  select case
    when substring(p_bytes from 1 for 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when substring(p_bytes from 1 for 3) = '\xffd8ff'::bytea then 'image/jpeg'
    when substring(p_bytes from 1 for 4) = '\x52494646'::bytea and substring(p_bytes from 9 for 4) = '\x57454250'::bytea then 'image/webp'
  end
$$;

create or replace function public.subir_archivo(p_tienda uuid, p_bytes bytea, p_ancho integer, p_alto integer)
returns table (id uuid, mime text, nuevo boolean) language plpgsql security definer set search_path = '' as $$
declare
  v_mime text := privado.tipo_imagen(p_bytes);
  v_sha text := encode(sha256(p_bytes), 'hex');
  v_id uuid;
begin
  if not privado.es_miembro(p_tienda) then
    raise exception 'Tienda no encontrada.' using errcode = 'P0002';
  end if;
  if v_mime is null then
    raise exception 'El archivo no es una imagen webp, png o jpg.' using errcode = 'P0001';
  end if;
  if octet_length(p_bytes) > 2097152 then
    raise exception 'La imagen supera los 2 MB.' using errcode = 'P0001';
  end if;

  select f.id into v_id from public.uploaded_files f where f.store_id = p_tienda and f.sha256 = v_sha;
  if v_id is not null then
    return query select v_id, v_mime, false;
    return;
  end if;

  if (select count(*) from public.uploaded_files f where f.store_id = p_tienda) >= 1000 then
    raise exception 'La tienda ya tiene 1000 imágenes subidas: es el máximo.' using errcode = 'P0001';
  end if;
  if (select coalesce(sum(f.size_bytes), 0) from public.uploaded_files f where f.store_id = p_tienda) + octet_length(p_bytes) > 200 * 1024 * 1024 then
    raise exception 'La tienda ya ocupa 200 MB en imágenes subidas: es el máximo.' using errcode = 'P0001';
  end if;

  insert into public.uploaded_files (store_id, mime, bytes, size_bytes, width, height, sha256, created_by)
  values (p_tienda, v_mime, p_bytes, octet_length(p_bytes),
    case when p_ancho between 1 and 20000 then p_ancho end, case when p_alto between 1 and 20000 then p_alto end,
    v_sha, (select auth.uid()))
  returning uploaded_files.id into v_id;
  return query select v_id, v_mime, true;
end $$;

revoke all on function public.subir_archivo(uuid, bytea, integer, integer) from public, anon;
grant execute on function public.subir_archivo(uuid, bytea, integer, integer) to authenticated;
revoke all on function privado.tipo_imagen(bytea) from public, anon, authenticated;
