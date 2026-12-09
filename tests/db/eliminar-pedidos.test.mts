import assert from "node:assert/strict";
import { test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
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

const eliminar = (e: E, usuario: string, ids: string[]) =>
  comoUsuario(e.db, usuario, async (tx) => (await tx.query<{ n: number }>("select public.eliminar_pedidos($1, $2::uuid[]) as n", [e.tienda, ids])).rows[0].n);

const existe = async (db: PGlite, id: string) => (await db.query("select 1 from public.orders where id = $1", [id])).rows.length === 1;
const existencias = async (e: E) =>
  Number((await e.db.query<{ n: number }>("select sum(available)::int as n from public.inventory_levels where variant_id = $1", [e.variante])).rows[0].n);

test("solo se eliminan pedidos cancelados o archivados, y solo los elimina el dueño", async () => {
  const e = await escenario();
  const abierto = await crearPedido(e, false);
  const archivado = await crearPedido(e, true);
  const cancelado = await crearPedido(e, false);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.archivar_pedidos($1, $2::uuid[], true)", [e.tienda, [archivado]]));
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [cancelado]));
  const antes = await existencias(e);

  assert.match(await falla(eliminar(e, e.beto, [archivado])), /Solo el dueño/);
  assert.equal(await eliminar(e, e.ana, [abierto, archivado, cancelado]), 2);
  assert.equal(await existe(e.db, abierto), true);
  assert.equal(await existe(e.db, archivado), false);
  assert.equal(await existe(e.db, cancelado), false);

  // en cascada: ni líneas, ni cobros, ni cronología del pedido; queda el apunte de auditoría
  for (const id of [archivado, cancelado]) {
    assert.equal((await e.db.query("select 1 from public.order_line_items where order_id = $1", [id])).rows.length, 0);
    assert.equal((await e.db.query("select 1 from public.order_transactions where order_id = $1", [id])).rows.length, 0);
    assert.equal((await e.db.query("select 1 from public.events where subject_type = 'order' and subject_id = $1", [id])).rows.length, 0);
  }
  assert.equal((await e.db.query("select 1 from public.audit_log where action = 'order.delete'")).rows.length, 2);
  // las existencias no cambian al eliminar
  assert.equal(await existencias(e), antes);
  // las cifras del cliente se recalculan: solo queda el pedido abierto, sin cobrar
  const c = (await e.db.query<{ orders_count: number; amount_spent_cents: string }>("select orders_count, amount_spent_cents from public.customers where id = $1", [e.cliente])).rows[0];
  assert.equal(c.orders_count, 1);
  assert.equal(Number(c.amount_spent_cents), 0);
});

test("otra tienda no puede eliminar pedidos ajenos", async () => {
  const e = await escenario();
  const id = await crearPedido(e, false);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [id]));
  const carla = await crearUsuario(e.db, "carla@ejemplo.test");
  await comoUsuario(e.db, carla, (tx) => tx.query("select public.crear_tienda('tienda-carla', 'tienda-carla')"));
  assert.match(await falla(eliminar(e, carla, [id])), /Tienda no encontrada/);
  assert.equal(await existe(e.db, id), true);
});
