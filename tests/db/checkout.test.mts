import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

// Tienda con una camiseta de 20 € (sin control de existencias), otra con existencias 0, envío y un código.
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-ana', 'tienda-ana') as id")).rows[0].id);
  const datos = await comoUsuario(db, ana, async (tx) => {
    const variante = async (titulo: string, inventario: boolean) => {
      const p = await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, $2, lower($2), 'active', $3) returning id",
        [tienda, titulo, inventario],
      );
      return (await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 2000) returning id", [tienda, p.rows[0].id])).rows[0].id;
    };
    const camiseta = await variante("Camiseta", false);
    const agotada = await variante("Agotada", true);
    const tarifa = (await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 495, '{ES}') returning id", [tienda])).rows[0].id;
    await tx.query("select public.guardar_descuento($1, null, $2, '{VERANO20}', '[]', '{}')", [
      tienda,
      JSON.stringify({ method: "code", kind: "amount_order", title: "", value_type: "percentage", percentage_bp: 2000, applies_to: "all", eligibility: "all", combines_order: true, combines_product: true, combines_shipping: true, starts_at: "2026-01-01T00:00:00Z" }),
    ]);
    return { camiseta, agotada, tarifa };
  });
  return { db, ana, beto, tienda, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

/** Crea un checkout como lo hace el servidor (con el cálculo de privado.calcular_checkout). */
async function checkout(e: E, lineas: { variant_id: string; quantity: number }[], codigos: string[] = []) {
  const calc = (await e.db.query<{ c: { total_cents: number } }>("select privado.calcular_checkout($1, $2, $3, 'ES', $4, 'lucia@ejemplo.test') as c", [e.tienda, JSON.stringify(lineas), e.tarifa, codigos])).rows[0].c;
  const k = await e.db.query<{ id: string }>(
    `insert into public.checkouts (store_id, mode, lines, discount_codes, shipping_rate_id, country, email, currency, expected_total_cents, calculation, stripe_session_id)
     values ($1, 'test', $2, $3, $4, 'ES', 'lucia@ejemplo.test', 'EUR', $5, $6, $7) returning id`,
    [e.tienda, JSON.stringify(lineas), codigos, e.tarifa, calc.total_cents, JSON.stringify(calc), `cs_test_${Math.random().toString(36).slice(2)}`],
  );
  return { id: k.rows[0].id, total: calc.total_cents };
}

const pago = (total: number, extra: object = {}) => ({
  session_id: "cs_x",
  payment_intent: "pi_123",
  amount_paid_cents: total,
  email: "Lucia@Ejemplo.test",
  name: "Lucía Pérez",
  phone: "+34600000000",
  shipping: { name: "Lucía Pérez Gil", address: { line1: "Calle Mayor 1", line2: null, city: "Segovia", state: "SG", postal_code: "40001", country: "ES" } },
  ...extra,
});

async function completar(e: E, id: string, p: object) {
  return (await e.db.query<{ id: string | null }>("select privado.completar_checkout($1, $2) as id", [id, JSON.stringify(p)])).rows[0].id;
}

test("el pago crea el pedido con el descuento, el cliente y el cobro, una sola vez", async () => {
  const e = await escenario();
  const k = await checkout(e, [{ variant_id: e.camiseta, quantity: 2 }], ["VERANO20"]);
  assert.ok(k.total > 0 && k.total < 4000 + 495);
  const pedido = await completar(e, k.id, pago(k.total));
  assert.ok(pedido);
  // Idempotente: el webhook y la comprobación directa pueden llegar los dos.
  assert.equal(await completar(e, k.id, pago(k.total)), pedido);
  assert.equal((await e.db.query("select 1 from public.orders where store_id = $1", [e.tienda])).rows.length, 1);

  const o = (await e.db.query<{ total_cents: string; financial_status: string; test: boolean; checkout_id: string; email: string; discount_cents: string }>(
    "select total_cents, financial_status, test, checkout_id, email, (discount_cents + order_discount_cents) as discount_cents from public.orders where id = $1", [pedido],
  )).rows[0];
  assert.equal(Number(o.total_cents), k.total);
  assert.equal(o.financial_status, "paid");
  assert.equal(o.test, true);
  assert.equal(o.checkout_id, k.id);
  assert.ok(Number(o.discount_cents) > 0);
  const c = (await e.db.query<{ first_name: string; email: string }>("select first_name, email from public.customers where store_id = $1", [e.tienda])).rows;
  assert.deepEqual(c, [{ first_name: "Lucía", email: "lucia@ejemplo.test" }]);
  const k2 = (await e.db.query<{ status: string; stripe_payment_intent_id: string }>("select status, stripe_payment_intent_id from public.checkouts where id = $1", [k.id])).rows[0];
  assert.deepEqual(k2, { status: "completed", stripe_payment_intent_id: "pi_123" });
  // Un pedido de prueba no gasta el uso del código.
  const usos = (await e.db.query<{ n: string }>("select coalesce(sum(usage_count), 0) as n from public.discount_codes where store_id = $1", [e.tienda])).rows[0];
  assert.equal(Number(usos.n), 0);
});

test("si lo pagado no cuadra, crea el pedido y deja un aviso crítico", async () => {
  const e = await escenario();
  const k = await checkout(e, [{ variant_id: e.camiseta, quantity: 1 }]);
  const pedido = await completar(e, k.id, pago(k.total - 100));
  assert.ok(pedido);
  const ev = (await e.db.query<{ critical: boolean }>("select critical from public.events where subject_id = $1 and kind = 'payment.mismatch'", [pedido])).rows;
  assert.deepEqual(ev, [{ critical: true }]);
});

test("pagado sin pedido posible queda para revisar, y solo un miembro lo resuelve", async () => {
  const e = await escenario();
  // Checkout con una variante sin existencias (como si se hubiera agotado mientras pagaba).
  const k = await e.db.query<{ id: string }>(
    `insert into public.checkouts (store_id, mode, lines, currency, expected_total_cents, calculation) values ($1, 'test', $2, 'EUR', 2000, '{}') returning id`,
    [e.tienda, JSON.stringify([{ variant_id: e.agotada, quantity: 1 }])],
  );
  assert.equal(await completar(e, k.rows[0].id, pago(2000)), null);
  const r = (await e.db.query<{ status: string; error: string; order_id: string | null }>("select status, error, order_id from public.checkouts where id = $1", [k.rows[0].id])).rows[0];
  assert.equal(r.status, "needs_review");
  assert.ok(r.error.length > 0);
  assert.equal(r.order_id, null);
  assert.equal((await e.db.query("select 1 from public.orders")).rows.length, 0);
  // Una segunda llegada del webhook no lo reintenta.
  assert.equal(await completar(e, k.rows[0].id, pago(2000)), null);

  await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.resolver_checkout($1)", [k.rows[0].id])));
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.resolver_checkout($1)", [k.rows[0].id]));
  assert.equal((await e.db.query<{ status: string }>("select status from public.checkouts where id = $1", [k.rows[0].id])).rows[0].status, "failed");
});

test("calcular_checkout rechaza productos que no están a la venta", async () => {
  const e = await escenario();
  await e.db.query("update public.products set status = 'draft' where store_id = $1", [e.tienda]);
  const m = await falla(e.db.query("select privado.calcular_checkout($1, $2, $3, 'ES', '{}', null)", [e.tienda, JSON.stringify([{ variant_id: e.camiseta, quantity: 1 }]), e.tarifa]));
  assert.match(m, /no está a la venta/);
});

test("la conexión de Stripe: solo el dueño la guarda y nadie lee los secretos", async () => {
  const e = await escenario();
  await e.db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [e.tienda, e.beto]);
  const guardar = (u: string, enc: string) =>
    comoUsuario(e.db, u, (tx) => tx.query("select public.guardar_proveedor_pago($1, 'test', 'restricted', 'AbC1', $2, 'acct_1', 'Cuenta', null, null)", [e.tienda, enc]));
  await falla(guardar(e.beto, "v1:x"));
  await falla(guardar(e.ana, "sin-cifrar"));
  await guardar(e.ana, "v1:x");
  const vista = await comoUsuario(e.db, e.beto, (tx) => tx.query<{ key_last4: string }>("select key_last4 from public.payment_providers"));
  assert.deepEqual(vista.rows, [{ key_last4: "AbC1" }]);
  await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select secret_key_enc from public.payment_providers")));
  await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select secret_key_enc from public.payment_providers")));
  await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.quitar_proveedor_pago($1)", [e.tienda])));
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.quitar_proveedor_pago($1)", [e.tienda]));
  assert.equal((await e.db.query("select 1 from public.payment_providers")).rows.length, 0);
});

test("un código promocional de Stripe rebaja el pedido y cuadra con lo cobrado", async () => {
  const e = await escenario();
  const k = await checkout(e, [{ variant_id: e.camiseta, quantity: 2 }]);
  assert.equal(k.total, 4000 + 495);
  // El cliente escribió BIENVENIDA en Stripe: −5,00 € (Stripe lo reparte también sobre la línea de envío).
  const pedido = await completar(e, k.id, pago(k.total - 500, { stripe_discount_cents: 500, stripe_discount_code: "BIENVENIDA" }));
  assert.ok(pedido);
  const o = (await e.db.query<{ total_cents: string; discount_cents: string; order_discount_cents: string; discount_codes: string[]; total_received_cents: string }>(
    "select total_cents, discount_cents, order_discount_cents, discount_codes, total_received_cents from public.orders where id = $1", [pedido],
  )).rows[0];
  assert.equal(Number(o.total_cents), k.total - 500);
  assert.equal(Number(o.total_received_cents), k.total - 500);
  assert.equal(Number(o.discount_cents), 500);
  assert.equal(Number(o.order_discount_cents), 500);
  assert.deepEqual(o.discount_codes, ["BIENVENIDA"]);
  const lineas = (await e.db.query<{ d: string }>("select sum(total_discount_cents) as d from public.order_line_items where order_id = $1", [pedido])).rows[0];
  assert.equal(Number(lineas.d), 500);
  const app = (await e.db.query<{ title: string; amount_cents: string; repartido: string }>(
    `select a.title, a.amount_cents, (select sum(amount_cents) from public.order_discount_allocations where application_id = a.id) as repartido
     from public.order_discount_applications a where a.order_id = $1`, [pedido],
  )).rows;
  assert.deepEqual(app.map((r) => [r.title, Number(r.amount_cents), Number(r.repartido)]), [["BIENVENIDA", 500, 500]]);
  // Cuadra: no hay aviso de diferencia, y sí queda en la cronología.
  assert.equal((await e.db.query("select 1 from public.events where subject_id = $1 and kind = 'payment.mismatch'", [pedido])).rows.length, 0);
  assert.equal((await e.db.query("select 1 from public.events where subject_id = $1 and kind = 'discount.stripe'", [pedido])).rows.length, 1);
});

test("el cupón que pone Konpify no se cuenta dos veces, y lo que no cabe en las líneas va al envío", async () => {
  const e = await escenario();
  // Con VERANO20 Konpify ya pasa un cupón a Stripe: amount_discount es ese mismo descuento.
  const k = await checkout(e, [{ variant_id: e.camiseta, quantity: 2 }], ["VERANO20"]);
  const desc = 4000 + 495 - k.total;
  const p1 = await completar(e, k.id, pago(k.total, { stripe_discount_cents: desc, stripe_discount_code: null }));
  const o1 = (await e.db.query<{ total_cents: string; discount_cents: string }>("select total_cents, discount_cents from public.orders where id = $1", [p1])).rows[0];
  assert.deepEqual([Number(o1.total_cents), Number(o1.discount_cents)], [k.total, desc]);
  assert.equal((await e.db.query("select 1 from public.events where subject_id = $1 and kind = 'discount.stripe'", [p1])).rows.length, 0);

  // Un código del 100 %: 40 € de artículos y 4,95 € de envío.
  const k2 = await checkout(e, [{ variant_id: e.camiseta, quantity: 2 }]);
  const p2 = await completar(e, k2.id, pago(0, { stripe_discount_cents: k2.total, stripe_discount_code: "GRATIS" }));
  const o2 = (await e.db.query<{ total_cents: string; order_discount_cents: string; shipping_discount_cents: string }>(
    "select total_cents, order_discount_cents, shipping_discount_cents from public.orders where id = $1", [p2],
  )).rows[0];
  assert.deepEqual([Number(o2.total_cents), Number(o2.order_discount_cents), Number(o2.shipping_discount_cents)], [0, 4000, 495]);
});
