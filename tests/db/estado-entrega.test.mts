import assert from "node:assert/strict";
import { test } from "node:test";
const ENVIO = { first_name: "Lucía", address1: "C/ Mayor 1", city: "Madrid", zip: "28013", country_code: "ES" };

import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-ana', 'tienda-ana') as id")).rows[0].id);
  await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tienda, beto]);
  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status) values ($1, 'Taza', 'taza', 'active') returning id", [tienda]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 1000) returning id", [tienda, p.rows[0].id]);
    const ubic = (await tx.query<{ id: string }>("select id from public.inventory_locations")).rows[0].id;
    await tx.query("select public.ajustar_inventario($1, $2, 10, 'initial')", [v.rows[0].id, ubic]);
    const c = await tx.query<{ id: string }>("insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'lucia@ejemplo.test') returning id", [tienda]);
    const t = await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 300, '{ES}') returning id", [tienda]);
    return { variante: v.rows[0].id, cliente: c.rows[0].id, tarifa: t.rows[0].id };
  });
  return { db, ana, beto, tienda, ...datos };
}
type E = Awaited<ReturnType<typeof escenario>>;

const crearPedido = (e: E, pagado: boolean) =>
  comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, $6, $3, null, null, $4, $5, '', '{}') as id", [
        e.tienda,
        JSON.stringify([{ variant_id: e.variante, quantity: 1 }]),
        e.cliente,
        JSON.stringify(ENVIO),
        pagado,
        e.tarifa,
      ])
    ).rows[0].id,
  );

const estado = (e: E, usuario: string, id: string, est: string) =>
  comoUsuario(e.db, usuario, (tx) => tx.query("select public.cambiar_estado_entrega($1, $2)", [id, est]));
const leer = async (e: E, id: string) =>
  (await e.db.query<{ delivery_status: string | null; fulfillment_status: string; preparing_at: Date | null; ready_at: Date | null; on_the_way_at: Date | null; delivered_at: Date | null }>(
    "select delivery_status, fulfillment_status, preparing_at, ready_at, on_the_way_at, delivered_at from public.orders where id = $1", [id])).rows[0];

test("el estado de entrega avanza, prepara los artículos y deja rastro en la cronología", async () => {
  const e = await escenario();
  const id = await crearPedido(e, false);
  assert.equal((await leer(e, id)).delivery_status, null);

  await estado(e, e.beto, id, "preparing");
  let o = await leer(e, id);
  assert.equal(o.delivery_status, "preparing");
  assert.ok(o.preparing_at);
  assert.equal(o.fulfillment_status, "unfulfilled");

  // «En camino» prepara antes los artículos pendientes y apunta la hora de «Listo»
  await estado(e, e.beto, id, "on_the_way");
  o = await leer(e, id);
  assert.equal(o.delivery_status, "on_the_way");
  assert.equal(o.fulfillment_status, "fulfilled");
  assert.ok(o.ready_at && o.on_the_way_at);

  await estado(e, e.ana, id, "delivered");
  assert.ok((await leer(e, id)).delivered_at);

  // volver atrás borra las horas de los pasos posteriores
  await estado(e, e.ana, id, "on_the_way");
  o = await leer(e, id);
  assert.equal(o.delivery_status, "on_the_way");
  assert.equal(o.delivered_at, null);

  const eventos = (await e.db.query("select 1 from public.events where subject_id = $1 and kind = 'order.delivery_status'", [id])).rows.length;
  assert.equal(eventos, 4);
  assert.match(await falla(estado(e, e.ana, id, "volando")), /no válido/);
});

test("«Marcar como preparado» deja el pedido en «Listo»; un pedido cancelado no cambia", async () => {
  const e = await escenario();
  const id = await crearPedido(e, true);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.preparar_pedido($1, null, null, null)", [id]));
  const o = await leer(e, id);
  assert.equal(o.delivery_status, "ready");
  assert.ok(o.ready_at);

  const otro = await crearPedido(e, false);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [otro]));
  assert.match(await falla(estado(e, e.ana, otro, "preparing")), /cancelado/);
});

test("otra tienda no puede cambiar el estado de entrega", async () => {
  const e = await escenario();
  const id = await crearPedido(e, false);
  const intruso = await crearUsuario(e.db, "intruso@ejemplo.test");
  assert.match(await falla(estado(e, intruso, id, "preparing")), /no encontrado/i);
});
