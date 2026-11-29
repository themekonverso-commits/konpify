import assert from "node:assert/strict";
import { test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const ENVIO = { first_name: "Lucía", address1: "C/ Mayor 1", city: "Madrid", zip: "28013", country_code: "ES" };

async function escenario({ ivaIncluido = true } = {}) {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crear(ana, "tienda-ana");
  await crear(beto, "tienda-beto");
  await db.query("update public.stores set taxes_included = $2 where id = $1", [tienda, ivaIncluido]);

  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>(
      "insert into public.products (store_id, title, handle, status) values ($1, 'Camiseta', 'camiseta', 'active') returning id",
      [tienda],
    );
    const v = await tx.query<{ id: string }>(
      "insert into public.product_variants (store_id, product_id, price_cents, sku) values ($1, $2, 2000, 'CAM-1') returning id",
      [tienda, p.rows[0].id],
    );
    const ubic = (await tx.query<{ id: string }>("select id from public.inventory_locations")).rows[0].id;
    await tx.query("select public.ajustar_inventario($1, $2, 5, 'initial')", [v.rows[0].id, ubic]);
    const tarifa = await tx.query<{ id: string }>(
      "insert into public.shipping_rates (store_id, name, price_cents, country_codes, max_subtotal_cents) values ($1, 'Estándar', 495, '{ES}', 5000) returning id",
      [tienda],
    );
    await tx.query("insert into public.tax_rates (store_id, country_code, name, rate) values ($1, 'ES', 'IVA', 0.21)", [tienda]);
    const c = await tx.query<{ id: string }>(
      "insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'lucia@ejemplo.test') returning id",
      [tienda],
    );
    return { variante: v.rows[0].id, tarifa: tarifa.rows[0].id, cliente: c.rows[0].id };
  });
  return { db, ana, beto, tienda, ...datos };
}

function crearPedido(
  db: PGlite,
  usuario: string,
  e: { tienda: string; variante: string; tarifa: string | null; cliente: string | null },
  { cantidad = 2, pagado = false, envio = ENVIO as object | null } = {},
) {
  return comoUsuario(db, usuario, async (tx) =>
    (
      await tx.query<{ id: string }>(
        "select public.crear_pedido_manual($1, $2, $3, $4, null, null, $5, $6, '', '{}') as id",
        [e.tienda, JSON.stringify([{ variant_id: e.variante, quantity: cantidad }]), e.tarifa, e.cliente, envio && JSON.stringify(envio), pagado],
      )
    ).rows[0].id,
  );
}

async function pedido(db: PGlite, id: string) {
  return (
    await db.query<{
      name: string;
      number: number;
      subtotal_cents: string;
      shipping_cents: string;
      tax_cents: string;
      total_cents: string;
      financial_status: string;
      fulfillment_status: string;
      total_received_cents: string;
      total_refunded_cents: string;
    }>("select * from public.orders where id = $1", [id])
  ).rows[0];
}

const existencias = async (db: PGlite, variante: string) =>
  (await db.query<{ n: number }>("select coalesce(sum(available), 0)::int as n from public.inventory_levels where variant_id = $1", [variante])).rows[0].n;

test("IVA incluido: el total es subtotal + envío y el impuesto se desglosa", async () => {
  const e = await escenario({ ivaIncluido: true });
  const p = await pedido(e.db, await crearPedido(e.db, e.ana, e));
  assert.equal(Number(p.subtotal_cents), 4000);
  assert.equal(Number(p.shipping_cents), 495);
  // 4495 × 0,21 / 1,21 = 780,12 → 780
  assert.equal(Number(p.tax_cents), 780);
  assert.equal(Number(p.total_cents), 4495);
});

test("IVA no incluido: el impuesto se suma al total", async () => {
  const e = await escenario({ ivaIncluido: false });
  const p = await pedido(e.db, await crearPedido(e.db, e.ana, e));
  // 4495 × 0,21 = 943,95 → 944
  assert.equal(Number(p.tax_cents), 944);
  assert.equal(Number(p.total_cents), 4495 + 944);
});

test("cliente exento: sin impuesto", async () => {
  const e = await escenario({ ivaIncluido: false });
  await comoUsuario(e.db, e.ana, (tx) => tx.query("update public.customers set tax_exempt = true where id = $1", [e.cliente]));
  const p = await pedido(e.db, await crearPedido(e.db, e.ana, e));
  assert.equal(Number(p.tax_cents), 0);
  assert.equal(Number(p.total_cents), 4495);
});

test("numeración correlativa con el prefijo de la tienda", async () => {
  const e = await escenario();
  const a = await pedido(e.db, await crearPedido(e.db, e.ana, e, { cantidad: 1 }));
  const b = await pedido(e.db, await crearPedido(e.db, e.ana, e, { cantidad: 1 }));
  assert.deepEqual([a.name, b.name], ["#1001", "#1002"]);
});

test("descuenta existencias y no vende lo que no hay", async () => {
  const e = await escenario();
  await e.db.query("update public.shipping_rates set max_subtotal_cents = null");
  await crearPedido(e.db, e.ana, e, { cantidad: 2 });
  assert.equal(await existencias(e.db, e.variante), 3);
  const error = await falla(crearPedido(e.db, e.ana, e, { cantidad: 4 }));
  assert.match(error, /No hay existencias suficientes/);
  assert.equal(await existencias(e.db, e.variante), 3);
  // El pedido fallido no consume número.
  const siguiente = await pedido(e.db, await crearPedido(e.db, e.ana, e, { cantidad: 1 }));
  assert.equal(siguiente.number, 1002);
});

test("la tarifa tiene que encajar con el país y el subtotal", async () => {
  const e = await escenario();
  const pais = await falla(crearPedido(e.db, e.ana, e, { envio: { ...ENVIO, country_code: "PT" } }));
  assert.match(pais, /no envía a ese país/);
  // 3 × 20 € = 60 € supera el máximo de 50 € de la tarifa.
  const importe = await falla(crearPedido(e.db, e.ana, e, { cantidad: 3 }));
  assert.match(importe, /no se aplica a este importe/);
  const sinTarifa = await falla(crearPedido(e.db, e.ana, { ...e, tarifa: null }));
  assert.match(sinTarifa, /Elige una tarifa/);
});

test("el presupuesto avisa sin fallar cuando falta la tarifa", async () => {
  const e = await escenario();
  const r = await comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ r: { total_cents: number; warning: string } }>("select public.presupuesto_pedido($1, $2, null, 'ES', null) as r", [
        e.tienda,
        JSON.stringify([{ variant_id: e.variante, quantity: 1 }]),
      ])
    ).rows[0].r,
  );
  assert.equal(r.total_cents, 2000);
  assert.match(r.warning, /Elige una tarifa/);
});

test("otra tienda no puede crear pedidos ni ver los de Ana", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  const error = await falla(crearPedido(e.db, e.beto, e));
  assert.match(error, /Tienda no encontrada/);
  await comoUsuario(e.db, e.beto, async (tx) => {
    assert.equal((await tx.query("select id from public.orders")).rows.length, 0);
    assert.equal((await tx.query("select id from public.events")).rows.length, 0);
  });
  const pagar = await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.marcar_pedido_pagado($1)", [id])));
  assert.match(pagar, /Pedido no encontrado/);
});

test("los pedidos no se escriben a mano desde el panel", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  const total = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("update public.orders set total_cents = 1 where id = $1", [id])));
  assert.match(total, /permission denied/);
  const insertar = await falla(
    comoUsuario(e.db, e.ana, (tx) =>
      tx.query("insert into public.order_transactions (store_id, order_id, kind, status, gateway, amount_cents, currency) values ($1, $2, 'sale', 'success', 'manual', 1, 'EUR')", [
        e.tienda,
        id,
      ]),
    ),
  );
  assert.match(insertar, /permission denied/);
  // Nota y etiquetas sí, y quedan en la cronología.
  await comoUsuario(e.db, e.ana, (tx) => tx.query("update public.orders set note = 'Regalo', tags = '{vip}' where id = $1", [id]));
  const clases = (await e.db.query<{ kind: string }>("select kind from public.events where subject_id = $1 order by id", [id])).rows.map((r) => r.kind);
  assert.deepEqual(clases, ["order.placed", "order.note_changed", "order.tags_changed"]);
});

test("cobro, preparación y cifras del cliente", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.marcar_pedido_pagado($1)", [id]));
  let p = await pedido(e.db, id);
  assert.equal(p.financial_status, "paid");
  assert.equal(Number(p.total_received_cents), 4495);
  const doble = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.marcar_pedido_pagado($1)", [id])));
  assert.match(doble, /ya no está pendiente/);

  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.preparar_pedido($1, 'Correos', 'PK123', null)", [id]));
  p = await pedido(e.db, id);
  assert.equal(p.fulfillment_status, "fulfilled");

  const c = (await e.db.query<{ orders_count: number; amount_spent_cents: string }>("select * from public.customers where id = $1", [e.cliente])).rows[0];
  assert.equal(c.orders_count, 1);
  assert.equal(Number(c.amount_spent_cents), 4495);
});

test("reembolso parcial y total; nunca más de lo cobrado", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e, { pagado: true });
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.reembolsar_pedido($1, 1000, false, 'Talla')", [id]));
  let p = await pedido(e.db, id);
  assert.equal(p.financial_status, "partially_refunded");
  const exceso = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.reembolsar_pedido($1, 4000, false, '')", [id])));
  assert.match(exceso, /no puede superar/);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.reembolsar_pedido($1, 3495, true, '')", [id]));
  p = await pedido(e.db, id);
  assert.equal(p.financial_status, "refunded");
  assert.equal(p.fulfillment_status, "restocked");
  assert.equal(await existencias(e.db, e.variante), 5);
  const c = (await e.db.query<{ amount_spent_cents: string }>("select amount_spent_cents from public.customers where id = $1", [e.cliente])).rows[0];
  assert.equal(Number(c.amount_spent_cents), 0);
});

test("cancelar un pedido pendiente lo anula y repone las existencias", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [id]));
  const p = await pedido(e.db, id);
  assert.equal(p.financial_status, "voided");
  assert.equal(await existencias(e.db, e.variante), 5);
  const otra = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [id])));
  assert.match(otra, /ya está cancelado/);
  const c = (await e.db.query<{ orders_count: number }>("select orders_count from public.customers where id = $1", [e.cliente])).rows[0];
  assert.equal(c.orders_count, 0);
});

test("el pedido conserva su copia aunque se borre el producto", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("delete from public.products"));
  const linea = (await e.db.query<{ title: string; sku: string; variant_id: string | null }>("select * from public.order_line_items where order_id = $1", [id])).rows[0];
  assert.equal(linea.title, "Camiseta");
  assert.equal(linea.sku, "CAM-1");
  assert.equal(linea.variant_id, null);
});

test("los comentarios quedan en la cronología con su autor", async () => {
  const e = await escenario();
  const id = await crearPedido(e.db, e.ana, e);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.comentar_pedido($1, 'Llamar antes de enviar')", [id]));
  const r = (await e.db.query<{ is_comment: boolean; author_id: string }>("select * from public.events where kind = 'comment.added'")).rows[0];
  assert.equal(r.is_comment, true);
  assert.equal(r.author_id, e.ana);
});
