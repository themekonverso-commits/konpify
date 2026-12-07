import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { telefonoE164 } from "../../src/lib/pedidos/telefono.ts";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

/** Igual que la API: rol anon con la tienda de la clave en los claims. */
function comoApi<T>(db: PGlite, tienda: string, fn: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon", kp_store: tienda })]);
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

// Tienda con una camiseta de 20 €, una con 1 unidad, envío de 2,50 € a España y un código del 10 %.
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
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
    const tarifa = (await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Domicilio', 250, '{ES}') returning id", [tienda])).rows[0].id;
    await tx.query("select public.guardar_descuento($1, null, $2, '{DOSVASOS5}', '[]', '{}')", [
      tienda,
      JSON.stringify({ method: "code", kind: "amount_order", title: "", value_type: "percentage", percentage_bp: 1000, applies_to: "all", eligibility: "all", combines_order: true, combines_product: true, combines_shipping: true, starts_at: "2026-01-01T00:00:00Z" }),
    ]);
    return { camiseta, tarifa };
  });
  return { db, ana, tienda, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

const entrada = (e: E, extra: object = {}) => ({
  lines: [{ variant_id: e.camiseta, quantity: 2 }],
  shipping_rate_id: e.tarifa,
  discount_codes: ["DOSVASOS5"],
  note: "Timbre 2B",
  custom_attributes: [],
  customer: { name: "Lucía Pérez", phone: "+34600111222", email: null },
  shipping_address: { name: "Lucía Pérez", address1: "Calle Feria 10", address2: "2B", zip: "41003", city: "Sevilla", province: "", country: "ES", phone: "+34600111222" },
  ...extra,
});

async function crear(e: E, datos: object, clave: string | null = null) {
  return (await e.db.query<{ id: string }>("select privado.crear_pedido_contra_entrega($1, $2, $3) as id", [e.tienda, JSON.stringify(datos), clave])).rows[0].id;
}

test("crea el pedido pendiente, contra entrega, con el mismo total que el carrito", async () => {
  const e = await escenario();
  const carrito = await comoApi(e.db, e.tienda, async (tx) =>
    (await tx.query<{ r: { total_cents: number } }>("select public.calcular_carrito_api($1, 'ES', $2, '{DOSVASOS5}') as r", [JSON.stringify([{ variant_id: e.camiseta, quantity: 2 }]), e.tarifa])).rows[0].r,
  );
  const id = await crear(e, entrada(e));
  const o = (await e.db.query<{ total_cents: string; financial_status: string; payment_method: string; source_name: string; phone: string; note: string; shipping_address: Record<string, string> }>(
    "select total_cents, financial_status, payment_method, source_name, phone, note, shipping_address from public.orders where id = $1", [id],
  )).rows[0];
  assert.equal(Number(o.total_cents), carrito.total_cents);
  assert.equal(o.financial_status, "pending");
  assert.equal(o.payment_method, "cash_on_delivery");
  assert.equal(o.source_name, "api");
  assert.equal(o.phone, "+34600111222");
  assert.equal(o.note, "Timbre 2B");
  assert.equal(o.shipping_address.address1, "Calle Feria 10");
  assert.equal(o.shipping_address.country_code, "ES");
  assert.equal(o.shipping_address.first_name, "Lucía");

  // Sin cobro registrado, un aviso en la cronología y el webhook orders/create en cola.
  assert.equal((await e.db.query("select 1 from public.order_transactions where order_id = $1", [id])).rows.length, 0);
  assert.equal((await e.db.query("select 1 from public.events where subject_id = $1 and kind = 'payment.cash_on_delivery'", [id])).rows.length, 1);

  // Se cobra en efectivo: «Marcar como pagado» lo deja pagado.
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.marcar_pedido_pagado($1)", [id]));
  assert.equal((await e.db.query<{ financial_status: string }>("select financial_status from public.orders where id = $1", [id])).rows[0].financial_status, "paid");
});

test("la misma clave de idempotencia devuelve el mismo pedido", async () => {
  const e = await escenario();
  const a = await crear(e, entrada(e), "pedido-123");
  const b = await crear(e, entrada(e), "pedido-123");
  assert.equal(a, b);
  assert.equal((await e.db.query("select 1 from public.orders where store_id = $1", [e.tienda])).rows.length, 1);
  // Sin clave, dos pedidos.
  await crear(e, entrada(e));
  assert.equal((await e.db.query("select 1 from public.orders where store_id = $1", [e.tienda])).rows.length, 2);
});

test("reutiliza el cliente por teléfono y si no, por email; si no existe, lo crea", async () => {
  const e = await escenario();
  await crear(e, entrada(e));
  await crear(e, entrada(e, { customer: { name: "Otro nombre", phone: "+34600111222", email: "lucia@ejemplo.test" } }));
  let clientes = (await e.db.query<{ first_name: string; phone: string; email: string | null; orders_count: number }>(
    "select first_name, phone, email, orders_count from public.customers where store_id = $1", [e.tienda],
  )).rows;
  assert.deepEqual(clientes, [{ first_name: "Lucía", phone: "+34600111222", email: null, orders_count: 2 }]);

  await e.db.query("insert into public.customers (store_id, first_name, email) values ($1, 'Marta', 'marta@ejemplo.test')", [e.tienda]);
  await crear(e, entrada(e, { customer: { name: "Marta Gil", phone: "+34600999888", email: "Marta@Ejemplo.test" } }));
  clientes = (await e.db.query("select 1 from public.customers where store_id = $1", [e.tienda])).rows as never;
  assert.equal(clientes.length, 2);
});

test("necesita la dirección si hay envío y rechaza códigos que no valen", async () => {
  const e = await escenario();
  assert.match(await falla(crear(e, entrada(e, { shipping_address: null }))), /dirección de envío|no envía/);
  assert.match(await falla(crear(e, entrada(e, { discount_codes: ["NOEXISTE"] }))), /NOEXISTE/);
  assert.equal((await e.db.query("select 1 from public.orders")).rows.length, 0);
});

test("solo las claves de servidor nuevas tienen orders:write, y la API no ve la función", async () => {
  const e = await escenario();
  const clave = (tipo: string, prefijo: string) =>
    comoUsuario(e.db, e.ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_clave_api($1, $2, 'Web', $3, $4) as id", [e.tienda, tipo, prefijo, createHash("sha256").update(prefijo).digest("hex")])).rows[0].id);
  const lectura = await clave("read", "kp_read_abcd");
  const servidor = await clave("server", "kp_srv_abcd");
  const alcances = async (id: string) => (await e.db.query<{ scopes: string[] }>("select scopes from public.api_keys where id = $1", [id])).rows[0].scopes;
  assert.ok(!(await alcances(lectura)).includes("orders:write"));
  assert.ok((await alcances(servidor)).includes("orders:write"));
  await falla(comoApi(e.db, e.tienda, (tx) => tx.query("select privado.crear_pedido_contra_entrega($1, $2, null)", [e.tienda, JSON.stringify(entrada(e))])));
});

test("telefonoE164 normaliza los teléfonos de España, Colombia y México", () => {
  assert.equal(telefonoE164("600 11 22 33", "ES"), "+34600112233");
  assert.equal(telefonoE164("+34 600-11-22-33"), "+34600112233");
  assert.equal(telefonoE164("0034600112233"), "+34600112233");
  assert.equal(telefonoE164("322 538 8514", "CO"), "+573225388514");
  assert.equal(telefonoE164("600112233", "FR"), null);
  assert.equal(telefonoE164("60011", "ES"), null);
  assert.equal(telefonoE164("hola"), null);
});
