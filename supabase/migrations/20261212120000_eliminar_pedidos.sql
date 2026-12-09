-- Eliminar pedidos (2026-12-09, petición del usuario para limpiar los pedidos de prueba de Banana's).
-- Como en Shopify: solo pedidos cancelados o archivados, solo el dueño y para siempre.
-- No toca existencias (al cancelar ya se repusieron; un pedido preparado ya salió del almacén) ni los usos
-- de descuentos. Las líneas, cobros, preparaciones, reembolsos y descuentos del pedido se borran en cascada;
-- checkouts, sesiones y borradores se quedan sin el enlace (on delete set null). La cronología del pedido se
-- borra; queda un apunte por pedido en audit_log con su número, total y estado de pago.

create or replace function public.eliminar_pedidos(p_tienda uuid, p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_cliente uuid;
  v_clientes uuid[];
begin
  if not privado.es_miembro(p_tienda) then raise exception 'Tienda no encontrada.' using errcode = 'P0002'; end if;
  if not privado.es_dueno(p_tienda) then
    raise exception 'Solo el dueño de la tienda puede eliminar pedidos.' using errcode = '42501';
  end if;
  if cardinality(p_ids) > 250 then raise exception 'Máximo 250 pedidos a la vez.' using errcode = 'P0001'; end if;

  with b as (
    select o.id, o.name, o.customer_id, o.total_cents, o.currency, o.financial_status, o.cancelled_at is not null as cancelado
    from public.orders o
    where o.store_id = p_tienda and o.id = any(p_ids) and (o.cancelled_at is not null or o.closed_at is not null)
    for update
  ), apunte as (
    insert into public.audit_log (store_id, actor_id, action, resource, resource_id, diff)
    select p_tienda, (select auth.uid()), 'order.delete', 'order', b.id::text,
      jsonb_build_object('name', b.name, 'total_cents', b.total_cents, 'currency', b.currency,
                         'financial_status', b.financial_status, 'cancelled', b.cancelado)
    from b
    returning 1
  ), cronologia as (
    delete from public.events e using b where e.store_id = p_tienda and e.subject_type = 'order' and e.subject_id = b.id
    returning 1
  ), borrados as (
    delete from public.orders o using b where o.id = b.id
    returning o.customer_id
  )
  select count(*)::int, coalesce(array_agg(distinct customer_id) filter (where customer_id is not null), '{}')
  into v_n, v_clientes from borrados;

  foreach v_cliente in array v_clientes loop
    perform privado.recalcular_cliente(v_cliente);
  end loop;
  return v_n;
end $$;

revoke all on function public.eliminar_pedidos(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.eliminar_pedidos(uuid, uuid[]) to authenticated;
