import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario } from "./base.mts";

// Checkout con el cliente y la dirección que manda la tienda (POST /checkouts con customer y shipping_address).
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-ana', 'tienda-ana') as id")).rows[0].id);
  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, 'Vaso', 'vaso', 'active', false) returning id", [tienda]);
    const camiseta = (await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 650) returning id", [tienda, p.rows[0].id])).rows[0].id;
    const tarifa = (await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Domicilio', 250, '{ES}') returning id", [tienda])).rows[0].id;
    return { camiseta, tarifa };
  });
  return { db, tienda, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

const direccion = { name: "Lucía Pérez", address1: "Calle Feria 10", address2: "2B", zip: "41003", city: "Sevilla", province: "Sevilla", country: "ES", phone: "+34600111222" };

async function checkout(e: E, cliente: object | null, dir: object | null, email: string | null = null) {
  const lineas = [{ variant_id: e.camiseta, quantity: 2 }];
  const calc = (await e.db.query<{ c: { total_cents: number } }>("select privado.calcular_checkout($1, $2, $3, 'ES', '{}', $4) as c", [e.tienda, JSON.stringify(lineas), e.tarifa, email])).rows[0].c;
  const k = await e.db.query<{ id: string }>(
    `insert into public.checkouts (store_id, mode, lines, shipping_rate_id, country, email, currency, expected_total_cents, calculation, stripe_session_id, customer, shipping_address)
     values ($1, 'live', $2, $3, 'ES', $4, 'EUR', $5, $6, $7, $8, $9) returning id`,
    [e.tienda, JSON.stringify(lineas), e.tarifa, email, calc.total_cents, JSON.stringify(calc), `cs_${Math.random().toString(36).slice(2)}`,
      cliente ? JSON.stringify(cliente) : null, dir ? JSON.stringify(dir) : null],
  );
  return { id: k.rows[0].id, total: calc.total_cents };
}

async function completar(e: E, id: string, pago: object) {
  return (await e.db.query<{ id: string | null }>("select privado.completar_checkout($1, $2) as id", [id, JSON.stringify(pago)])).rows[0].id;
}

test("con la dirección de la tienda, el pedido la usa aunque Stripe no recoja ninguna", async () => {
  const e = await escenario();
  const k = await checkout(e, { name: "Lucía Pérez", phone: "+34600111222", email: null }, direccion);
  const id = await completar(e, k.id, { payment_intent: "pi_1", amount_paid_cents: k.total, email: "lucia@ejemplo.test", name: null, phone: null, shipping: null });
  assert.ok(id);
  const o = (await e.db.query<{ phone: string; email: string; financial_status: string; shipping_address: Record<string, string> }>(
    "select phone, email, financial_status, shipping_address from public.orders where id = $1", [id])).rows[0];
  assert.equal(o.financial_status, "paid");
  assert.equal(o.phone, "+34600111222");
  assert.equal(o.email, "lucia@ejemplo.test");
  assert.deepEqual(
    { a: o.shipping_address.address1, b: o.shipping_address.address2, cp: o.shipping_address.zip, n: o.shipping_address.first_name, p: o.shipping_address.country_code },
    { a: "Calle Feria 10", b: "2B", cp: "41003", n: "Lucía", p: "ES" },
  );
  const c = (await e.db.query("select first_name, last_name, phone, email from public.customers where store_id = $1", [e.tienda])).rows;
  assert.deepEqual(c, [{ first_name: "Lucía", last_name: "Pérez", phone: "+34600111222", email: "lucia@ejemplo.test" }]);
});

test("sin email, crea el cliente por teléfono y reutiliza el mismo en la siguiente compra", async () => {
  const e = await escenario();
  for (let i = 0; i < 2; i++) {
    const k = await checkout(e, { name: "Lucía Pérez", phone: "+34600111222", email: null }, direccion);
    assert.ok(await completar(e, k.id, { payment_intent: `pi_${i}`, amount_paid_cents: k.total, email: null, name: null, phone: null, shipping: null }));
  }
  const c = (await e.db.query<{ n: string }>("select count(*) as n from public.customers where store_id = $1", [e.tienda])).rows[0];
  assert.equal(Number(c.n), 1);
});

test("un cliente que ya existe solo rellena lo que le falta", async () => {
  const e = await escenario();
  await e.db.query("insert into public.customers (store_id, first_name, last_name, email) values ($1, 'Lu', 'P.', 'lucia@ejemplo.test')", [e.tienda]);
  const k = await checkout(e, { name: "Lucía Pérez", phone: "+34600111222", email: "lucia@ejemplo.test" }, direccion, "lucia@ejemplo.test");
  assert.ok(await completar(e, k.id, { payment_intent: "pi_1", amount_paid_cents: k.total, email: "lucia@ejemplo.test", name: "Otra", phone: null, shipping: null }));
  const c = (await e.db.query("select first_name, last_name, phone from public.customers where store_id = $1", [e.tienda])).rows;
  assert.deepEqual(c, [{ first_name: "Lu", last_name: "P.", phone: "+34600111222" }]);
});

test("sin datos de la tienda sigue usando lo que recoge Stripe, e ignora un teléfono no válido", async () => {
  const e = await escenario();
  const k = await checkout(e, null, null);
  const id = await completar(e, k.id, {
    payment_intent: "pi_1", amount_paid_cents: k.total, email: "Marta@Ejemplo.test", name: "Marta Gil", phone: "600 11 22 33",
    shipping: { name: "Marta Gil", address: { line1: "Calle Real 1", line2: null, city: "Segovia", state: "SG", postal_code: "40001", country: "ES" } },
  });
  assert.ok(id);
  const o = (await e.db.query<{ phone: string | null; shipping_address: Record<string, string> }>("select phone, shipping_address from public.orders where id = $1", [id])).rows[0];
  assert.equal(o.phone, null);
  assert.equal(o.shipping_address.address1, "Calle Real 1");
  const c = (await e.db.query("select first_name, email, phone from public.customers where store_id = $1", [e.tienda])).rows;
  assert.deepEqual(c, [{ first_name: "Marta", email: "marta@ejemplo.test", phone: null }]);
});
