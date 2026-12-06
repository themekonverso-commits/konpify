import assert from "node:assert/strict";
import { test } from "node:test";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

/** Igual que la API: rol anon con la tienda de la clave en los claims. */
function comoApi<T>(db: PGlite, tienda: string | null, fn: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(tienda ? { role: "anon", kp_store: tienda } : { role: "anon" })]);
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

type Carrito = {
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  shipping_cents: number;
  discount_codes: string[];
  discount_codes_rejected: { code: string; reason: string }[];
  discount_codes_pending: { code: string; reason: string }[];
  discount_applications: Record<string, unknown>[];
  shipping_rates: { id: string; title: string; price_cents: number }[];
  lines: Record<string, unknown>[];
};

// Tienda con IVA incluido, envío 4,95 € a España, una camiseta activa de 20 € y un borrador.
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crear(ana, "tienda-ana");
  const tiendaBeto = await crear(beto, "tienda-beto");
  const datos = await comoUsuario(db, ana, async (tx) => {
    const producto = async (titulo: string, estado: string, inventario: boolean) => {
      const p = await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, $2, lower($2), $3, $4) returning id",
        [tienda, titulo, estado, inventario],
      );
      const v = await tx.query<{ id: string }>(
        "insert into public.product_variants (store_id, product_id, price_cents, cost_cents) values ($1, $2, 2000, 800) returning id",
        [tienda, p.rows[0].id],
      );
      return v.rows[0].id;
    };
    const camiseta = await producto("Camiseta", "active", false);
    const borrador = await producto("Borrador", "draft", false);
    const agotado = await producto("Agotado", "active", true);
    const tarifa = await tx.query<{ id: string }>(
      "insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 495, '{ES}') returning id",
      [tienda],
    );
    await tx.query("insert into public.tax_rates (store_id, country_code, name, rate, applies_to_shipping) values ($1, 'ES', 'IVA', 0.21, true)", [tienda]);
    const c = await tx.query<{ id: string }>("insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'lucia@ejemplo.test') returning id", [tienda]);
    const guardar = (d: object, codigos: string[], clientes: string[] = []) =>
      tx.query("select public.guardar_descuento($1, null, $2, $3, '[]', $4)", [tienda, JSON.stringify(d), codigos, clientes]);
    const base = { method: "code", applies_to: "all", eligibility: "all", combines_order: true, combines_product: true, combines_shipping: true, starts_at: "2026-01-01T00:00:00Z" };
    await guardar({ ...base, kind: "amount_order", title: "", value_type: "percentage", percentage_bp: 2000 }, ["VERANO20"]);
    await guardar({ ...base, kind: "amount_order", title: "", value_type: "fixed_amount", amount_cents: 500, eligibility: "customers" }, ["VIP5"], [c.rows[0].id]);
    await guardar({ ...base, kind: "amount_order", title: "", value_type: "fixed_amount", amount_cents: 300, once_per_customer: true }, ["UNAVEZ"]);
    await guardar({ ...base, kind: "free_shipping", method: "automatic", title: "Envío gratis desde 50 €", min_subtotal_cents: 5000 }, []);
    return { camiseta, borrador, agotado, tarifa: tarifa.rows[0].id };
  });
  return { db, tienda, tiendaBeto, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

function carrito(e: E, tienda: string | null, lineas: { variant_id: string; quantity: number }[], codigos: string[] = [], tarifa: string | null = e.tarifa) {
  return comoApi(e.db, tienda, async (tx) =>
    (await tx.query<{ r: Carrito }>("select public.calcular_carrito_api($1, 'ES', $2, $3) as r", [JSON.stringify(lineas), tarifa, codigos])).rows[0].r,
  );
}

test("calcula el carrito con un código y oculta lo interno", async () => {
  const e = await escenario();
  const r = await carrito(e, e.tienda, [{ variant_id: e.camiseta, quantity: 1 }], ["verano20"]);
  assert.equal(r.subtotal_cents, 2000);
  assert.equal(r.discount_cents, 400);
  assert.equal(r.total_cents, 2000 - 400 + 495);
  assert.deepEqual(r.discount_codes, ["VERANO20"]);
  assert.equal(r.discount_codes_rejected.length, 0);
  assert.equal(r.shipping_rates.length, 1);
  assert.equal(r.shipping_rates[0].price_cents, 495);
  // Ni existencias ni ids internos del descuento.
  assert.equal("available" in r.lines[0], false);
  assert.equal(r.lines[0].available_for_sale, true);
  assert.equal("discount_id" in r.discount_applications[0], false);
  assert.equal("code_id" in r.discount_applications[0], false);
});

test("aplica los descuentos automáticos sin código", async () => {
  const e = await escenario();
  const r = await carrito(e, e.tienda, [{ variant_id: e.camiseta, quantity: 3 }]);
  assert.equal(r.subtotal_cents, 6000);
  assert.equal(r.shipping_cents, 495);
  assert.equal(r.total_cents, 6000);
  assert.equal(r.discount_applications[0].title, "Envío gratis desde 50 €");
});

test("lo que depende del cliente queda pendiente; lo inexistente, rechazado", async () => {
  const e = await escenario();
  const r = await carrito(e, e.tienda, [{ variant_id: e.camiseta, quantity: 1 }], ["VIP5", "UNAVEZ", "NOEXISTE"]);
  assert.deepEqual(r.discount_codes_pending.map((p) => p.code).sort(), ["UNAVEZ", "VIP5"]);
  assert.deepEqual(r.discount_codes_rejected.map((p) => p.code), ["NOEXISTE"]);
  assert.equal(r.discount_cents, 0);
});

test("marca las líneas sin existencias", async () => {
  const e = await escenario();
  const r = await carrito(e, e.tienda, [{ variant_id: e.agotado, quantity: 1 }]);
  assert.equal(r.lines[0].available_for_sale, false);
});

test("no deja calcular con productos ocultos a la API ni de otra tienda", async () => {
  const e = await escenario();
  assert.match(await falla(carrito(e, e.tienda, [{ variant_id: e.borrador, quantity: 1 }])), /no está a la venta/);
  assert.match(await falla(carrito(e, e.tiendaBeto, [{ variant_id: e.camiseta, quantity: 1 }], [], null)), /no está a la venta/);
  assert.match(await falla(carrito(e, e.tiendaBeto, [{ variant_id: e.camiseta, quantity: 1 }])), /no está a la venta|tarifa/);
});

test("sin clave no hay carrito, y una tarifa de otra tienda no vale", async () => {
  const e = await escenario();
  assert.match(await falla(carrito(e, null, [{ variant_id: e.camiseta, quantity: 1 }])), /Clave no válida/);
  const otra = await comoUsuario(e.db, await crearUsuario(e.db, "carla@ejemplo.test"), async (tx) => {
    const t = (await tx.query<{ id: string }>("select public.crear_tienda('tienda-carla', 'tienda-carla') as id")).rows[0].id;
    return (await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'X', 1, '{ES}') returning id", [t])).rows[0].id;
  });
  assert.match(await falla(carrito(e, e.tienda, [{ variant_id: e.camiseta, quantity: 1 }], [], otra)), /tarifa/);
});
