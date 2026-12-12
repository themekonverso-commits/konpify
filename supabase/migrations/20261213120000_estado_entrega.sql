-- Estado de entrega del pedido (2026-12-12, seguimiento del pedido de Banana's).
-- Recibido (el pedido existe) → En preparación → Listo → En camino → Entregado. Un pedido para recoger
-- se queda en «Listo» hasta «Entregado» (sin «En camino»); eso lo decide la tienda, no la base de datos.
-- «Listo», «En camino» y «Entregado» preparan antes los artículos pendientes con preparar_pedido, y
-- «Marcar como preparado» deja el pedido en «Listo». Se puede volver a un paso anterior (por si alguien se
-- equivoca de botón): se borran las horas de los pasos posteriores. Cada cambio queda en la cronología.

alter table public.orders
  add column delivery_status text check (delivery_status in ('preparing', 'ready', 'on_the_way', 'delivered')),
  add column preparing_at timestamptz,
  add column ready_at timestamptz,
  add column on_the_way_at timestamptz,
  add column delivered_at timestamptz;

-- Los pedidos ya preparados quedan en «Listo» desde su primera preparación.
update public.orders o set delivery_status = 'ready',
  ready_at = coalesce((select min(f.created_at) from public.fulfillments f where f.order_id = o.id), o.updated_at)
where o.fulfillment_status = 'fulfilled' and o.cancelled_at is null;

-- Al preparar (botón «Marcar como preparado» o la API), el pedido pasa a «Listo» si aún no había llegado.
create or replace function privado.entrega_al_preparar()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.fulfillment_status = 'fulfilled' and old.fulfillment_status <> 'fulfilled'
     and (new.delivery_status is null or new.delivery_status = 'preparing') then
    new.delivery_status := 'ready';
    new.ready_at := now();
  end if;
  return new;
end $$;

create trigger orders_entrega_al_preparar before update of fulfillment_status on public.orders
  for each row execute function privado.entrega_al_preparar();

create or replace function public.cambiar_estado_entrega(p_pedido uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype := privado.pedido_del_miembro(p_pedido);
  v_orden constant text[] := array['preparing', 'ready', 'on_the_way', 'delivered'];
  v_paso integer := array_position(v_orden, p_estado);
begin
  if v_paso is null then raise exception 'Estado de entrega no válido.' using errcode = 'P0001'; end if;
  if o.cancelled_at is not null then raise exception 'El pedido está cancelado.' using errcode = 'P0001'; end if;
  if o.delivery_status is not distinct from p_estado then return; end if;

  if v_paso >= 2 and o.fulfillment_status <> 'fulfilled' then
    perform public.preparar_pedido(p_pedido, null, null, null);
  end if;

  update public.orders set
    delivery_status = p_estado,
    preparing_at = case when v_paso >= 1 then coalesce(preparing_at, case when v_paso = 1 then now() end) end,
    ready_at = case when v_paso >= 2 then coalesce(ready_at, now()) end,
    on_the_way_at = case when v_paso >= 3 then coalesce(on_the_way_at, case when v_paso = 3 then now() end) end,
    delivered_at = case when v_paso >= 4 then coalesce(delivered_at, now()) end
  where id = p_pedido;

  perform privado.evento(o.store_id, 'order', o.id, 'order.delivery_status',
    case p_estado
      when 'preparing' then 'Pedido en preparación.'
      when 'ready' then 'Pedido listo.'
      when 'on_the_way' then 'Pedido en camino.'
      else 'Pedido entregado.' end,
    jsonb_build_object('delivery_status', p_estado));
end $$;

revoke all on function public.cambiar_estado_entrega(uuid, text) from public, anon, authenticated;
grant execute on function public.cambiar_estado_entrega(uuid, text) to authenticated;
revoke all on function privado.entrega_al_preparar() from public, anon, authenticated;
