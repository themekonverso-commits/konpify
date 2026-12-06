-- MCP de Konpify: claves para que un asistente (Claude) opere la tienda.
--
-- Una clave MCP (kp_mcp_…) pertenece a la persona que la crea y actúa como ella: el servidor
-- MCP consulta con el rol `authenticated` y su usuario en los claims, así que RLS y las
-- comprobaciones de cada función (dueño, miembro) deciden igual que en el panel. Si esa persona
-- deja de ser miembro de la tienda, la clave deja de valer.
--   * mcp_read  → alcance mcp:read (solo consultar).
--   * mcp_write → mcp:read y mcp:write (también cambiar cosas; lo delicado pide confirmación).
-- Solo el dueño las crea. Cada acción de escritura queda en audit_log como «mcp.<acción>».

alter table public.api_keys drop constraint api_keys_kind_check;
alter table public.api_keys add constraint api_keys_kind_check check (kind in ('read', 'server', 'mcp'));
alter table public.api_keys drop constraint api_keys_prefix_check;
alter table public.api_keys add constraint api_keys_prefix_check check (prefix ~ '^kp_(read|srv|mcp)_[A-Za-z0-9_-]{4,8}$');

create or replace function public.crear_clave_api(
  p_tienda uuid, p_tipo text, p_nombre text, p_prefijo text, p_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := (select auth.uid());
  v_clave uuid;
  v_kind text := case when p_tipo in ('mcp_read', 'mcp_write') then 'mcp' else p_tipo end;
begin
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda gestiona las claves.' using errcode = '42501';
  end if;
  if p_tipo not in ('read', 'server', 'mcp_read', 'mcp_write') then
    raise exception 'Tipo de clave no válido.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.api_keys where store_id = p_tienda and revoked_at is null) >= 20 then
    raise exception 'Máximo 20 claves activas por tienda. Revoca alguna antes.' using errcode = 'P0001';
  end if;

  insert into public.api_keys (store_id, kind, name, prefix, key_hash, scopes, created_by)
  values (
    p_tienda, v_kind, btrim(p_nombre), p_prefijo, p_hash,
    case p_tipo
      when 'read' then array['catalog:read', 'events:write']
      when 'server' then array['checkouts:write', 'orders:read', 'customers:write']
      when 'mcp_read' then array['mcp:read']
      else array['mcp:read', 'mcp:write']
    end,
    v_usuario
  )
  returning id into v_clave;

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, v_usuario, 'api_key.create', 'api_key', v_clave::text,
          jsonb_build_object('kind', v_kind, 'type', p_tipo, 'name', btrim(p_nombre), 'prefix', p_prefijo));

  return v_clave;
end $$;

-- Las claves de la API pública no sirven para el MCP ni al revés.
create or replace function public.verificar_clave_api(p_hash text)
returns table (store_id uuid, kind text, scopes text[], allowed_origins text[], currency text, locale text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_hash !~ '^[0-9a-f]{64}$' then return; end if;
  select k.id into v_id from public.api_keys k where k.key_hash = p_hash and k.revoked_at is null and k.kind <> 'mcp';
  if v_id is null then return; end if;
  update public.api_keys set last_used_at = now()
  where id = v_id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return query
    select k.store_id, k.kind, k.scopes, s.allowed_origins, s.currency, s.locale
    from public.api_keys k join public.stores s on s.id = k.store_id
    where k.id = v_id;
end $$;

create or replace function public.verificar_clave_mcp(p_hash text)
returns table (key_id uuid, store_id uuid, user_id uuid, email text, scopes text[], store_name text, currency text, locale text, timezone text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_hash !~ '^[0-9a-f]{64}$' then return; end if;
  select k.id into v_id
    from public.api_keys k
    join public.store_members m on m.store_id = k.store_id and m.user_id = k.created_by
    where k.key_hash = p_hash and k.revoked_at is null and k.kind = 'mcp';
  if v_id is null then return; end if;
  update public.api_keys set last_used_at = now()
  where id = v_id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return query
    select k.id, k.store_id, k.created_by, u.email::text, k.scopes, s.name, s.currency, s.locale, s.timezone
    from public.api_keys k
    join public.stores s on s.id = k.store_id
    join auth.users u on u.id = k.created_by
    where k.id = v_id;
end $$;

revoke all on function public.verificar_clave_mcp(text) from public, anon, authenticated;
grant execute on function public.verificar_clave_mcp(text) to anon;

-- Registro de lo que hace el asistente, con la persona dueña de la clave como autora.
create or replace function public.registrar_accion_mcp(p_tienda uuid, p_accion text, p_recurso text, p_id text, p_detalle jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_accion !~ '^[a-z_]{2,60}$' or p_recurso !~ '^[a-z_]{2,40}$' then
    raise exception 'Acción no válida.' using errcode = 'P0001';
  end if;
  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (p_tienda, (select auth.uid()), 'mcp.' || p_accion, p_recurso, left(p_id, 100), coalesce(p_detalle, '{}'));
end $$;

revoke all on function public.registrar_accion_mcp(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_accion_mcp(uuid, text, text, text, jsonb) to authenticated;
