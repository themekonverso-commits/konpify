import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const ENVIO = { first_name: "Lucía", address1: "C/ Mayor 1", city: "Madrid", zip: "28013", country_code: "ES" };

// Tienda con IVA incluido (21 %), envío 4,95 € a España y dos productos: camiseta 20 € y gorra 7 €.
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crear(ana, "tienda-ana");
  const tiendaBeto = await crear(beto, "tienda-beto");
  const datos = await comoUsuario(db, ana, async (tx) => {
    const producto = async (titulo: string, precio: number) => {
      const p = await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, $2, lower($2), 'active', false) returning id",
        [tienda, titulo],
      );
      const v = await tx.query<{ id: string }>(
        "insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, $3) returning id",
        [tienda, p.rows[0].id, precio],
      );
      return { producto: p.rows[0].id, variante: v.rows[0].id };
    };
    const camiseta = await producto("Camiseta", 2000);
    const gorra = await producto("Gorra", 700);
    const tarifa = await tx.query<{ id: string }>(
      "insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 495, '{ES}') returning id",
      [tienda],
    );
    await tx.query("insert into public.tax_rates (store_id, country_code, name, rate, applies_to_shipping) values ($1, 'ES', 'IVA', 0.21, true)", [tienda]);
    const c = await tx.query<{ id: string }>(
      "insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'lucia@ejemplo.test') returning id",
      [tienda],
    );
    return { camiseta, gorra, tarifa: tarifa.rows[0].id, cliente: c.rows[0].id };
  });
  return { db, ana, beto, tienda, tiendaBeto, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

function guardar(e: E, datos: object, codigos: string[] = [], objetivos: object[] = [], clientes: string[] = [], id: string | null = null) {
  return comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ id: string }>("select public.guardar_descuento($1, $2, $3, $4, $5, $6) as id", [
        e.tienda, id, JSON.stringify(datos), codigos, JSON.stringify(objetivos), clientes,
      ])
    ).rows[0].id,
  );
}

type Presupuesto = {
  subtotal_cents: number;
  discount_cents: number;
  product_discount_cents: number;
  order_discount_cents: number;
  shipping_discount_cents: number;
  tax_cents: number;
  total_cents: number;
  discount_codes: string[];
  discount_codes_rejected: { code: string; reason: string }[];
  discount_applications: { title: string; amount_cents: number; class: string; lines: { index: number; amount_cents: number }[] }[];
  lines: { discount_cents: number }[];
};

function presupuesto(e: E, lineas: { variant_id: string; quantity: number }[], codigos: string[] = [], cliente: string | null = null) {
  return comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ r: Presupuesto }>("select public.presupuesto_pedido($1, $2, $3, 'ES', $4, $5) as r", [
        e.tienda, JSON.stringify(lineas), e.tarifa, cliente, codigos,
      ])
    ).rows[0].r,
  );
}

function pedido(e: E, lineas: { variant_id: string; quantity: number }[], codigos: string[] = [], cliente: string | null = null) {
  return comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ id: string }>(
        "select public.crear_pedido_manual($1, $2, $3, $4, null, null, $5, false, '', '{}', $6) as id",
        [e.tienda, JSON.stringify(lineas), e.tarifa, cliente, JSON.stringify(ENVIO), codigos],
      )
    ).rows[0].id,
  );
}

const PCT = (bp: number) => ({ value_type: "percentage", percentage_bp: bp });
const FIJO = (cents: number) => ({ value_type: "fixed_amount", amount_cents: cents });

test("código de pedido en porcentaje: rebaja el subtotal y el IVA se calcula sobre lo rebajado", async () => {
  const e = await escenario();
  await guardar(e, { method: "code", kind: "amount_order", title: "Bienvenida", ...PCT(1000) }, ["BIENVENIDA10"]);
  const r = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 2 }], ["bienvenida10"]);
  assert.equal(r.subtotal_cents, 4000);
  assert.equal(r.order_discount_cents, 400);
  assert.equal(r.total_cents, 4000 - 400 + 495);
  // IVA incluido: (3600 + 495) × 0,21 / 1,21
  assert.equal(r.tax_cents, Math.round((3600 + 495) * 0.21 / 1.21));
  assert.deepEqual(r.discount_codes, ["BIENVENIDA10"]);
  assert.equal(r.lines[0].discount_cents, 400);
});

test("importe fijo repartido entre líneas: la suma cuadra al céntimo", async () => {
  const e = await escenario();
  await guardar(e, { method: "code", kind: "amount_products", title: "Diez", ...FIJO(1000) }, ["DIEZ"]);
  const r = await presupuesto(e, [
    { variant_id: e.camiseta.variante, quantity: 1 },
    { variant_id: e.gorra.variante, quantity: 1 },
  ], ["DIEZ"]);
  assert.equal(r.product_discount_cents, 1000);
  assert.equal(r.lines[0].discount_cents + r.lines[1].discount_cents, 1000);
  // 2000 : 700 → 740,74 y 259,26 → mayor resto: 741 y 259
  assert.deepEqual(r.lines.map((l) => l.discount_cents), [741, 259]);
});

test("solo en productos concretos y con importe fijo por artículo", async () => {
  const e = await escenario();
  await guardar(
    e,
    { method: "automatic", kind: "amount_products", title: "Gorras -2 €", ...FIJO(200), applies_on_each_item: true, applies_to: "products" },
    [],
    [{ side: "gets", product_id: e.gorra.producto }],
  );
  const r = await presupuesto(e, [
    { variant_id: e.camiseta.variante, quantity: 1 },
    { variant_id: e.gorra.variante, quantity: 3 },
  ]);
  assert.deepEqual(r.lines.map((l) => l.discount_cents), [0, 600]);
  assert.equal(r.discount_applications[0].title, "Gorras -2 €");
});

test("combinaciones: sin permiso gana el mayor; con permiso, los porcentajes de pedido van sobre la misma base", async () => {
  const e = await escenario();
  await guardar(e, { method: "automatic", kind: "amount_order", title: "Auto 10", ...PCT(1000) });
  await guardar(e, { method: "code", kind: "amount_order", title: "Veinte", ...PCT(2000) }, ["VEINTE"]);
  let r = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 5 }], ["VEINTE"]);
  assert.equal(r.order_discount_cents, 2000);
  assert.equal(r.discount_applications.length, 1);

  const e2 = await escenario();
  await guardar(e2, { method: "automatic", kind: "amount_order", title: "Auto 10", ...PCT(1000), combines_order: true });
  await guardar(e2, { method: "code", kind: "amount_order", title: "Veinte", ...PCT(2000), combines_order: true }, ["VEINTE"]);
  r = await presupuesto(e2, [{ variant_id: e2.camiseta.variante, quantity: 5 }], ["VEINTE"]);
  assert.equal(r.order_discount_cents, 1000 + 2000, "10 % + 20 % de 10.000, no en cascada");
});

test("un código que no puede combinarse se rechaza con su motivo", async () => {
  const e = await escenario();
  await guardar(e, { method: "automatic", kind: "amount_order", title: "Auto 30", ...PCT(3000) });
  await guardar(e, { method: "code", kind: "amount_order", title: "Cinco", ...PCT(500) }, ["CINCO"]);
  const r = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["CINCO"]);
  assert.equal(r.order_discount_cents, 600);
  assert.match(r.discount_codes_rejected[0].reason, /combinar/);
});

test("compra 2 camisetas y llévate la gorra gratis (la unidad más barata)", async () => {
  const e = await escenario();
  await guardar(
    e,
    {
      method: "automatic", kind: "bxgy", title: "2 + gorra", applies_to: "products",
      buys_type: "quantity", buys_quantity: 2, buys_applies_to: "products", gets_quantity: 1, gets_effect: "free", uses_per_order_limit: 1,
    },
    [],
    [{ side: "buys", product_id: e.camiseta.producto }, { side: "gets", product_id: e.gorra.producto }],
  );
  const sin = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 1 }, { variant_id: e.gorra.variante, quantity: 1 }]);
  assert.equal(sin.product_discount_cents, 0);
  const con = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 2 }, { variant_id: e.gorra.variante, quantity: 2 }]);
  assert.equal(con.product_discount_cents, 700, "una sola gorra: límite de 1 uso por pedido");
});

test("envío gratis desde 30 € y solo a España", async () => {
  const e = await escenario();
  await guardar(e, { method: "automatic", kind: "free_shipping", title: "Envío gratis", min_subtotal_cents: 3000, combines_order: true });
  const poco = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 1 }]);
  assert.equal(poco.shipping_discount_cents, 0);
  const mucho = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 2 }]);
  assert.equal(mucho.shipping_discount_cents, 495);
  assert.equal(mucho.total_cents, 4000);
});

test("límite de usos y una vez por cliente; el pedido guarda la foto y los usos suben", async () => {
  const e = await escenario();
  const id = await guardar(e, { method: "code", kind: "amount_order", title: "Único", ...PCT(1000), usage_limit: 1 }, ["UNICO"]);
  const p = await pedido(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["UNICO"], e.cliente);
  const o = (await e.db.query<{ discount_cents: string; discount_codes: string[]; total_cents: string }>(
    "select discount_cents, discount_codes, total_cents from public.orders where id = $1", [p])).rows[0];
  assert.equal(Number(o.discount_cents), 200);
  assert.deepEqual(o.discount_codes, ["UNICO"]);
  const apps = await e.db.query("select * from public.order_discount_applications where order_id = $1", [p]);
  assert.equal(apps.rows.length, 1);
  const usos = (await e.db.query<{ usage_count: number }>("select usage_count from public.discounts where id = $1", [id])).rows[0];
  assert.equal(usos.usage_count, 1);
  assert.match(await falla(pedido(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["UNICO"], e.cliente)), /todas las veces/);

  await guardar(e, { method: "code", kind: "amount_order", title: "Por cliente", ...PCT(500), once_per_customer: true }, ["UNAVEZ"]);
  await pedido(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["UNAVEZ"], e.cliente);
  assert.match(await falla(pedido(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["UNAVEZ"], e.cliente)), /ya ha usado/);
});

test("estados: programado, caducado, inexistente; desactivar lo deja caducado", async () => {
  const e = await escenario();
  const manana = new Date(Date.now() + 86_400_000).toISOString();
  await guardar(e, { method: "code", kind: "amount_order", title: "Futuro", ...PCT(1000), starts_at: manana }, ["FUTURO"]);
  const id = await guardar(e, { method: "code", kind: "amount_order", title: "Hoy", ...PCT(1000) }, ["HOY"]);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cambiar_descuentos($1, $2, 'desactivar')", [e.tienda, [id]]));
  const r = await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["FUTURO", "HOY", "NOEXISTE"]);
  assert.deepEqual(
    r.discount_codes_rejected.map((x) => x.reason),
    ["Este código todavía no está activo.", "Este código ha caducado.", "Este código no existe."],
  );
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cambiar_descuentos($1, $2, 'activar')", [e.tienda, [id]]));
  assert.equal((await presupuesto(e, [{ variant_id: e.camiseta.variante, quantity: 1 }], ["hoy"])).order_discount_cents, 200);
});

test("validación de códigos y aislamiento entre tiendas", async () => {
  const e = await escenario();
  await guardar(e, { method: "code", kind: "amount_order", title: "A", ...PCT(1000) }, ["VERANO"]);
  assert.match(await falla(guardar(e, { method: "code", kind: "amount_order", title: "B", ...PCT(1000) }, ["verano"])), /ya existe/);
  assert.match(await falla(guardar(e, { method: "code", kind: "amount_order", title: "C", ...PCT(1000) }, ["con espacio"])), /no es válido/);
  assert.match(await falla(guardar(e, { method: "code", kind: "amount_order", title: "D", ...PCT(1000) }, [])), /al menos un código/);
  const visibles = await comoUsuario(e.db, e.beto, async (tx) => (await tx.query("select id from public.discounts")).rows.length);
  assert.equal(visibles, 0);
  assert.match(
    await falla(comoUsuario(e.db, e.beto, (tx) =>
      tx.query("select public.guardar_descuento($1, null, $2, '{X123}', '[]', '{}')", [e.tienda, JSON.stringify({ method: "code", kind: "amount_order", ...PCT(1000) })]))),
    /no encontrada/,
  );
});

test("el reparto por el mayor resto nunca pierde ni inventa céntimos", async () => {
  const e = await escenario();
  for (const [importe, pesos] of [[100, [50, 30, 20]], [10, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]], [1, [5, 5]], [999, [3333, 3333, 3334]], [7, [0, 10, 0]], [0, [1, 2]]] as const) {
    const r = (await e.db.query<{ r: number[] }>("select privado.repartir($1, $2) as r", [importe, pesos])).rows[0].r.map(Number);
    assert.equal(r.reduce((a, b) => a + b, 0), importe);
    r.forEach((x, i) => assert.ok(x <= pesos[i]));
  }
});
