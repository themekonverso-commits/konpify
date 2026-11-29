-- Bloque 9 · Pedidos preliminares (borradores), acciones masivas, registro de
-- exportaciones y RGPD (borrar un cliente anonimizando sus pedidos).

-- Consentimiento: fecha también para SMS y WhatsApp (el bloque 5 solo la guardaba para email).
alter table public.customers add column sms_marketing_updated_at timestamptz, add column whatsapp_marketing_updated_at timestamptz;

create or replace function privado.consentimiento_cliente()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.email is null and new.email_marketing_state = 'subscribed' then
    raise exception 'Sin email no puede aceptar marketing por email.' using errcode = 'P0001';
  end if;
  if new.phone is null and (new.sms_marketing_state = 'subscribed' or new.whatsapp_marketing_state = 'subscribed') then
    raise exception 'Sin teléfono no puede aceptar marketing por SMS o WhatsApp.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' or new.email_marketing_state is distinct from old.email_marketing_state then
    new.email_marketing_updated_at := now();
  end if;
  if tg_op = 'INSERT' or new.sms_marketing_state is distinct from old.sms_marketing_state then
    new.sms_marketing_updated_at := now();
  end if;
  if tg_op = 'INSERT' or new.whatsapp_marketing_state is distinct from old.whatsapp_marketing_state then
    new.whatsapp_marketing_updated_at := now();
  end if;
  return new;
end $$;

-- Pedidos preliminares ------------------------------------------------------------------
-- Un borrador guarda la intención (líneas, cliente, envío). Los totales se calculan al
-- vuelo con privado.calcular_pedido y se congelan solo al convertirlo en pedido.

create table public.draft_orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  number integer not null,
  name text not null,
  status text not null default 'open' check (status in ('open', 'completed')),
  customer_id uuid,
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  shipping_address jsonb,
  shipping_rate_id uuid,
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 250),
  note text not null default '' check (char_length(note) <= 5000),
  tags text[] not null default '{}' check (cardinality(tags) <= 50),
  completed_order_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, number),
  foreign key (customer_id, store_id) references public.customers (id, store_id) on delete set null (customer_id),
  foreign key (completed_order_id, store_id) references public.orders (id, store_id) on delete set null (completed_order_id)
);

create index draft_orders_store_idx on public.draft_orders (store_id, status, updated_at desc);

create trigger draft_orders_updated_at before update on public.draft_orders
  for each row execute function privado.tocar_updated_at();

create or replace function public.guardar_borrador(
  p_tienda uuid, p_borrador uuid, p_lineas jsonb, p_tarifa uuid, p_cliente uuid, p_email text,
  p_envio jsonb, p_nota text, p_etiquetas text[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_numero integer;
  v_prefijo text;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_cliente is not null and not exists (select 1 from public.customers where id = p_cliente and store_id = p_tienda) then
    raise exception 'Cliente no encontrado.' using errcode = 'P0002';
  end if;
  -- Valida que las variantes existen en esta tienda (modo tolerante: el envío puede faltar aún).
  perform privado.calcular_pedido(p_tienda, p_lineas, p_tarifa, upper(p_envio ->> 'country_code'), false, false);

  if p_borrador is null then
    select order_prefix into v_prefijo from public.stores where id = p_tienda for update;
    select coalesce(max(number), 0) + 1 into v_numero from public.draft_orders where store_id = p_tienda;
    insert into public.draft_orders (store_id, number, name, customer_id, email, shipping_address, shipping_rate_id, lines, note, tags, created_by)
    values (p_tienda, v_numero, v_prefijo || 'B' || v_numero, p_cliente, nullif(btrim(p_email), ''), p_envio, p_tarifa, p_lineas,
      coalesce(p_nota, ''), coalesce(p_etiquetas, '{}'), (select auth.uid()))
    returning id into v_id;
  else
    update public.draft_orders set customer_id = p_cliente, email = nullif(btrim(p_email), ''), shipping_address = p_envio,
      shipping_rate_id = p_tarifa, lines = p_lineas, note = coalesce(p_nota, ''), tags = coalesce(p_etiquetas, '{}')
    where id = p_borrador and store_id = p_tienda and status = 'open'
    returning id into v_id;
    if v_id is null then raise exception 'El borrador no existe o ya se convirtió en pedido.' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.completar_borrador(p_borrador uuid, p_pagado boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.draft_orders%rowtype;
  v_pedido uuid;
begin
  select * into b from public.draft_orders where id = p_borrador for update;
  if b.id is null or not privado.es_miembro(b.store_id) then raise exception 'Borrador no encontrado.' using errcode = 'P0002'; end if;
  if b.status <> 'open' then raise exception 'Este borrador ya es un pedido.' using errcode = 'P0001'; end if;
  if b.customer_id is null and b.email is null then
    raise exception 'El pedido necesita un cliente o un email.' using errcode = 'P0001';
  end if;

  v_pedido := privado.crear_pedido(b.store_id, b.lines, b.shipping_rate_id, b.customer_id, b.email, null,
    b.shipping_address, null, p_pagado, 'manual', 'draft', b.note, b.tags);
  update public.events set message = 'Pedido creado a partir del borrador ' || b.name || '.'
  where subject_type = 'order' and subject_id = v_pedido and kind = 'order.placed';
  update public.draft_orders set status = 'completed', completed_order_id = v_pedido where id = b.id;
  return v_pedido;
end $$;

-- Acciones masivas sobre pedidos ---------------------------------------------------------

-- Archivar = cerrar (sale de «Abiertos»). Los cancelados ya están cerrados y no se tocan.
create or replace function public.archivar_pedidos(p_tienda uuid, p_ids uuid[], p_archivar boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if cardinality(p_ids) > 250 then raise exception 'Máximo 250 pedidos a la vez.' using errcode = 'P0001'; end if;
  with cambiados as (
    update public.orders set closed_at = case when p_archivar then now() end
    where store_id = p_tienda and id = any(p_ids) and cancelled_at is null
      and (closed_at is null) = p_archivar
    returning id
  ), eventos as (
    insert into public.events (store_id, subject_type, subject_id, kind, message, author_type, author_id)
    select p_tienda, 'order', id, case when p_archivar then 'order.archived' else 'order.unarchived' end,
      case when p_archivar then 'Pedido archivado.' else 'Pedido desarchivado.' end, 'staff', (select auth.uid())
    from cambiados
    returning 1
  )
  select count(*) into v_n from eventos;
  return v_n;
end $$;

-- Marca como preparados los pedidos que lo admiten (no cancelados, con artículos pendientes).
create or replace function public.preparar_pedidos(p_tienda uuid, p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if cardinality(p_ids) > 250 then raise exception 'Máximo 250 pedidos a la vez.' using errcode = 'P0001'; end if;
  for v_id in
    select o.id from public.orders o
    where o.store_id = p_tienda and o.id = any(p_ids) and o.cancelled_at is null
      and exists (select 1 from public.order_line_items l where l.order_id = o.id and l.quantity - l.fulfilled_quantity - l.restocked_quantity > 0)
  loop
    perform public.preparar_pedido(v_id, null, null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Registro de exportaciones (auditoría, sin datos personales) ------------------------------

create or replace function public.registrar_exportacion(p_tienda uuid, p_recurso text, p_filas integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if p_recurso not in ('orders', 'customers', 'products', 'customer_data') then
    raise exception 'Recurso no válido.' using errcode = 'P0001';
  end if;
  insert into public.audit_log (store_id, actor_id, action, resource, diff)
  values (p_tienda, (select auth.uid()), 'export.' || p_recurso, p_recurso, jsonb_build_object('rows', p_filas));
end $$;

-- RGPD: borrar un cliente ----------------------------------------------------------------
-- Se borra la ficha (direcciones, metacampos, cronología del cliente) y se anonimizan sus
-- pedidos: fuera email, teléfono y dirección; se conservan importes, artículos y el país
-- de envío (impuestos). Solo el dueño, porque no se puede deshacer.
create or replace function public.borrar_cliente_rgpd(p_cliente uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c public.customers%rowtype;
  v_pedidos integer;
begin
  select * into c from public.customers where id = p_cliente for update;
  if c.id is null or not privado.es_miembro(c.store_id) then raise exception 'Cliente no encontrado.' using errcode = 'P0002'; end if;
  if not privado.es_dueno(c.store_id) then
    raise exception 'Solo el dueño de la tienda puede borrar los datos de un cliente.' using errcode = '42501';
  end if;

  with anonimizados as (
    update public.orders set
      email = null, phone = null, customer_id = null,
      shipping_address = case when shipping_address is null then null else jsonb_strip_nulls(jsonb_build_object('country_code', shipping_address ->> 'country_code')) end,
      billing_address = case when billing_address is null then null else jsonb_strip_nulls(jsonb_build_object('country_code', billing_address ->> 'country_code')) end
    where customer_id = c.id
    returning id
  ), eventos as (
    insert into public.events (store_id, subject_type, subject_id, kind, message, author_type, author_id)
    select c.store_id, 'order', id, 'order.anonymized', 'Datos personales del cliente borrados a petición suya (RGPD). Se conservan importes y artículos.', 'staff', (select auth.uid())
    from anonimizados
    returning 1
  )
  select count(*) into v_pedidos from eventos;

  delete from public.draft_orders where customer_id = c.id and status = 'open';
  update public.draft_orders set email = null, shipping_address = null, customer_id = null where customer_id = c.id;
  delete from public.events where subject_type = 'customer' and subject_id = c.id;
  delete from public.customers where id = c.id;

  insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
  values (c.store_id, (select auth.uid()), 'customer.erase', 'customer', c.id::text, jsonb_build_object('orders_anonymized', v_pedidos));
  return v_pedidos;
end $$;

-- Borrar un cliente ya solo va por la función anterior (antes, delete directo).
revoke delete on public.customers from authenticated;

-- Permisos ------------------------------------------------------------------------------

revoke all on table public.draft_orders from anon, authenticated;
grant select on public.draft_orders to authenticated;
grant delete on public.draft_orders to authenticated;
alter table public.draft_orders enable row level security;
create policy draft_orders_miembros_leen on public.draft_orders for select to authenticated using (privado.es_miembro(store_id));
create policy draft_orders_miembros_borran_abiertos on public.draft_orders for delete to authenticated
  using (privado.es_miembro(store_id) and status = 'open');

revoke all on function public.guardar_borrador(uuid, uuid, jsonb, uuid, uuid, text, jsonb, text, text[]),
  public.completar_borrador(uuid, boolean), public.archivar_pedidos(uuid, uuid[], boolean), public.preparar_pedidos(uuid, uuid[]),
  public.registrar_exportacion(uuid, text, integer), public.borrar_cliente_rgpd(uuid) from public, anon, authenticated;
grant execute on function public.guardar_borrador(uuid, uuid, jsonb, uuid, uuid, text, jsonb, text, text[]),
  public.completar_borrador(uuid, boolean), public.archivar_pedidos(uuid, uuid[], boolean), public.preparar_pedidos(uuid, uuid[]),
  public.registrar_exportacion(uuid, text, integer), public.borrar_cliente_rgpd(uuid) to authenticated;

revoke execute on all functions in schema privado from public;
grant execute on function privado.es_miembro(uuid), privado.es_dueno(uuid), privado.tipo_metacampo_valido(text) to authenticated;
grant execute on function privado.tienda_api(), privado.producto_publico(uuid), privado.definicion_metaobjeto_publica(uuid) to anon;
