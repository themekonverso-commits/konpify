-- Clave de visitas (kp_pub_…): la única clave que se puede poner en el código del navegador.
--
-- Solo tiene el alcance `events:write` (POST /events, analítica de sesiones): no lee el catálogo,
-- ni pedidos, ni nada de la tienda. Así el navegador del visitante llama a Konpify directamente y
-- la ubicación aproximada es la suya, no la del servidor de la tienda. El servidor exige además que
-- la petición venga de uno de los orígenes permitidos de la tienda (src/lib/api/origen.ts).

alter table public.api_keys drop constraint api_keys_kind_check;
alter table public.api_keys add constraint api_keys_kind_check check (kind in ('read', 'server', 'mcp', 'public'));
alter table public.api_keys drop constraint api_keys_prefix_check;
alter table public.api_keys add constraint api_keys_prefix_check check (prefix ~ '^kp_(read|srv|mcp|pub)_[A-Za-z0-9_-]{4,8}$');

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
  if p_tipo not in ('read', 'server', 'public', 'mcp_read', 'mcp_write') then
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
      when 'server' then array['checkouts:write', 'orders:read', 'orders:write', 'customers:write']
      when 'public' then array['events:write']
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
