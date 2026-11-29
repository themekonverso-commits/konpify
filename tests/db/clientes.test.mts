import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tiendaAna = await crear(ana, "tienda-ana");
  const tiendaBeto = await crear(beto, "tienda-beto");
  const cliente = await comoUsuario(db, ana, async (tx) =>
    (
      await tx.query<{ id: string }>(
        "insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'Lucia@Ejemplo.test') returning id",
        [tiendaAna],
      )
    ).rows[0].id,
  );
  return { db, ana, beto, tiendaAna, tiendaBeto, cliente };
}

test("aislamiento de clientes entre tiendas", async () => {
  const { db, beto } = await escenario();
  const n = await comoUsuario(db, beto, async (tx) => (await tx.query("select id from public.customers")).rows.length);
  assert.equal(n, 0);
});

test("email único por tienda sin distinguir mayúsculas; en otra tienda se puede repetir", async () => {
  const { db, ana, beto, tiendaAna, tiendaBeto } = await escenario();
  const e = await falla(
    comoUsuario(db, ana, (tx) => tx.query("insert into public.customers (store_id, email) values ($1, 'lucia@ejemplo.test')", [tiendaAna])),
  );
  assert.match(e, /duplicate key|unique/);
  await comoUsuario(db, beto, (tx) => tx.query("insert into public.customers (store_id, email) values ($1, 'lucia@ejemplo.test')", [tiendaBeto]));
});

test("un cliente necesita email o teléfono, con formato válido", async () => {
  const { db, ana, tiendaAna } = await escenario();
  for (const [email, telefono] of [
    [null, null],
    ["no-es-email", null],
    [null, "612345678"],
  ]) {
    const e = await falla(
      comoUsuario(db, ana, (tx) => tx.query("insert into public.customers (store_id, email, phone) values ($1, $2, $3)", [tiendaAna, email, telefono])),
    );
    assert.match(e, /check constraint/);
  }
  await comoUsuario(db, ana, (tx) => tx.query("insert into public.customers (store_id, phone) values ($1, '+34612345678')", [tiendaAna]));
});

test("consentimiento: hace falta el canal y se registra la fecha", async () => {
  const { db, ana, tiendaAna, cliente } = await escenario();
  const sinTelefono = await falla(
    comoUsuario(db, ana, (tx) => tx.query("update public.customers set whatsapp_marketing_state = 'subscribed' where id = $1", [cliente])),
  );
  assert.match(sinTelefono, /Sin teléfono/);
  await comoUsuario(db, ana, (tx) =>
    tx.query("update public.customers set phone = '+34612345678', email_marketing_state = 'subscribed', whatsapp_marketing_state = 'subscribed' where id = $1", [cliente]),
  );
  const r = await db.query<{ e: Date | null; w: Date | null }>("select email_marketing_updated_at as e, whatsapp_marketing_updated_at as w from public.customers where id = $1", [cliente]);
  assert.ok(r.rows[0].e instanceof Date && r.rows[0].w instanceof Date);
  void tiendaAna;
});

test("las cifras del cliente no se pueden editar desde el panel", async () => {
  const { db, ana, cliente } = await escenario();
  const e = await falla(comoUsuario(db, ana, (tx) => tx.query("update public.customers set amount_spent_cents = 999999 where id = $1", [cliente])));
  assert.match(e, /permission denied/);
});

test("una dirección no puede ser de un cliente de otra tienda", async () => {
  const { db, tiendaBeto, cliente } = await escenario();
  const e = await falla(
    db.query("insert into public.customer_addresses (store_id, customer_id, address1, city, country_code) values ($1, $2, 'C/ Mayor 1', 'Madrid', 'ES')", [
      tiendaBeto,
      cliente,
    ]),
  );
  assert.match(e, /foreign key/);
});

test("el personal lee las tarifas pero solo el dueño las cambia", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tiendaAna, beto]);
  await comoUsuario(db, ana, (tx) =>
    tx.query("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 495, '{ES}')", [tiendaAna]),
  );
  await comoUsuario(db, beto, async (tx) => {
    assert.equal((await tx.query("select id from public.shipping_rates where store_id = $1", [tiendaAna])).rows.length, 1);
  });
  const e = await falla(
    comoUsuario(db, beto, (tx) =>
      tx.query("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Gratis', 0, '{ES}')", [tiendaAna]),
    ),
  );
  assert.match(e, /row-level security/);
});

test("el tipo de IVA es una fracción entre 0 y 1, uno por país", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, (tx) => tx.query("insert into public.tax_rates (store_id, country_code, name, rate) values ($1, 'ES', 'IVA', 0.21)", [tiendaAna]));
  const repetido = await falla(
    comoUsuario(db, ana, (tx) => tx.query("insert into public.tax_rates (store_id, country_code, name, rate) values ($1, 'ES', 'IVA 2', 0.10)", [tiendaAna])),
  );
  assert.match(repetido, /duplicate key|unique/);
  const porcentaje = await falla(
    comoUsuario(db, ana, (tx) => tx.query("insert into public.tax_rates (store_id, country_code, name, rate) values ($1, 'PT', 'IVA', 23)", [tiendaAna])),
  );
  assert.match(porcentaje, /check constraint/);
});

test("metacampos de cliente: el cliente tiene que existir y se borran con él", async () => {
  const { db, ana, tiendaAna, cliente } = await escenario();
  const definicion = await comoUsuario(db, ana, async (tx) =>
    (
      await tx.query<{ id: string }>(
        "insert into public.metafield_definitions (store_id, owner_type, key, name, type) values ($1, 'CUSTOMER', 'talla', 'Talla habitual', 'single_line_text_field') returning id",
        [tiendaAna],
      )
    ).rows[0].id,
  );
  const inexistente = await falla(
    comoUsuario(db, ana, (tx) =>
      tx.query("insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value) values ($1, $2, '', gen_random_uuid(), '', '', '', 'M')", [
        tiendaAna,
        definicion,
      ]),
    ),
  );
  assert.match(inexistente, /no existe/);
  await comoUsuario(db, ana, async (tx) => {
    const d = (await tx.query<{ id: string }>("select id from public.metafield_definitions where key = 'talla'")).rows[0].id;
    await tx.query("insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value) values ($1, $2, '', $3, '', '', '', 'M')", [
      tiendaAna,
      d,
      cliente,
    ]);
    await tx.query("select public.borrar_cliente_rgpd($1)", [cliente]);
  });
  assert.equal((await db.query("select id from public.metafields")).rows.length, 0);
});

test("la auditoría de clientes no guarda datos personales", async () => {
  const { db } = await escenario();
  const r = await db.query<{ diff: Record<string, string> }>("select diff from public.audit_log where resource = 'customer'");
  assert.equal(r.rows.length, 1);
  assert.ok(!JSON.stringify(r.rows[0].diff).toLowerCase().includes("lucia"));
  assert.deepEqual(Object.keys(r.rows[0].diff).sort(), ["email_marketing", "sms_marketing", "whatsapp_marketing"]);
});
