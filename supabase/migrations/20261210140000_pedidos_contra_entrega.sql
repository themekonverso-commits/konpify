-- Pedidos contra entrega (pago en efectivo al recibirlo) creados por la API pública.
--
-- La tienda llama a POST /orders con su clave de servidor (alcance nuevo `orders:write`). El pedido
-- se calcula con la misma función que los demás, nace pendiente de pago con el método
-- «Contra entrega · efectivo», y la tienda lo marca como pagado al cobrarlo (Marcar como pagado).
-- Solo las claves de servidor creadas desde ahora llevan `orders:write`: las que ya existen no ganan
-- permisos sin que el dueño lo decida (para tenerlo, crea una clave nueva).

alter table public.orders
  add column payment_method text check (payment_method is null or payment_method in ('cash_on_delivery')),
  add column idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 255);

create unique index orders_idempotencia on public.orders (store_id, idempotency_key) where idempotency_key is not null;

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
      when 'server' then array['checkouts:write', 'orders:read', 'orders:write', 'customers:write']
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

-- Crea el pedido contra entrega. p_entrada (ya validada en el servidor):
--   lines, shipping_rate_id, discount_codes, note, custom_attributes, session_id,
--   customer { name, phone (E.164), email? }, shipping_address { name, address1, address2?, zip, city, province?, country, phone }.
-- Con la misma clave de idempotencia devuelve el pedido ya creado, sin duplicarlo.
create or replace function privado.crear_pedido_contra_entrega(p_tienda uuid, p_entrada jsonb, p_idempotencia text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_pedido uuid;
  v_cliente uuid;
  v_c jsonb := p_entrada -> 'customer';
  v_d jsonb := p_entrada -> 'shipping_address';
  v_nombre text := btrim(coalesce(v_c ->> 'name', ''));
  v_tel text := nullif(btrim(v_c ->> 'phone'), '');
  v_email text := lower(nullif(btrim(v_c ->> 'email'), ''));
  v_nombre_envio text := coalesce(nullif(btrim(v_d ->> 'name'), ''), v_nombre);
  v_envio jsonb;
  v_sesion uuid := nullif(p_entrada ->> 'session_id', '')::uuid;
begin
  if p_idempotencia is not null then
    select id into v_pedido from public.orders where store_id = p_tienda and idempotency_key = p_idempotencia;
    if v_pedido is not null then return v_pedido; end if;
  end if;

  -- Cliente: por teléfono y, si no, por email. Se reutiliza tal cual (sin pisar sus datos) o se crea.
  if v_tel is not null then
    select id into v_cliente from public.customers where store_id = p_tienda and phone = v_tel order by created_at limit 1;
  end if;
  if v_cliente is null and v_email is not null then
    select id into v_cliente from public.customers where store_id = p_tienda and lower(email) = v_email;
  end if;
  if v_cliente is null then
    insert into public.customers (store_id, first_name, last_name, email, phone)
    values (p_tienda, left(split_part(v_nombre, ' ', 1), 100),
      left(coalesce(nullif(btrim(substr(v_nombre, length(split_part(v_nombre, ' ', 1)) + 1)), ''), ''), 100),
      v_email, v_tel)
    returning id into v_cliente;
  end if;

  if jsonb_typeof(v_d) = 'object' then
    v_envio := jsonb_build_object(
      'first_name', split_part(v_nombre_envio, ' ', 1),
      'last_name', nullif(btrim(substr(v_nombre_envio, length(split_part(v_nombre_envio, ' ', 1)) + 1)), ''),
      'address1', v_d ->> 'address1', 'address2', nullif(btrim(v_d ->> 'address2'), ''), 'city', v_d ->> 'city',
      'province', nullif(btrim(v_d ->> 'province'), ''), 'zip', v_d ->> 'zip', 'country_code', upper(v_d ->> 'country'),
      'phone', coalesce(nullif(btrim(v_d ->> 'phone'), ''), v_tel));
  end if;

  v_pedido := privado.crear_pedido(p_tienda, p_entrada -> 'lines', nullif(p_entrada ->> 'shipping_rate_id', '')::uuid, v_cliente,
    v_email, v_tel, v_envio, null, false, 'manual', 'api', coalesce(p_entrada ->> 'note', ''), '{}',
    coalesce(p_entrada -> 'custom_attributes', '[]'), 'api', false,
    coalesce((select array_agg(x) from jsonb_array_elements_text(p_entrada -> 'discount_codes') x), '{}'));

  update public.orders set payment_method = 'cash_on_delivery', idempotency_key = p_idempotencia where id = v_pedido;
  perform privado.evento(p_tienda, 'order', v_pedido, 'payment.cash_on_delivery',
    'Pago contra entrega en efectivo: márcalo como pagado cuando lo cobres.', '{}', 'api');

  if v_sesion is not null then
    update public.storefront_sessions set order_id = v_pedido
    where id = v_sesion and store_id = p_tienda and order_id is null;
  end if;
  return v_pedido;
end $$;

revoke all on function privado.crear_pedido_contra_entrega(uuid, jsonb, text) from public, anon, authenticated;
