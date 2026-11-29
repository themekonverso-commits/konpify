import assert from "node:assert/strict";
import { test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const ENVIO = { first_name: "Lucía", last_name: "Pérez", address1: "C/ Mayor 1", city: "Madrid", zip: "28013", country_code: "ES" };

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crear(ana, "tienda-ana");
  const tiendaBeto = await crear(beto, "tienda-beto");
  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, 'Taza', 'taza', 'active', false) returning id", [tienda]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 1000) returning id", [tienda, p.rows[0].id]);
    const t = await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Estándar', 500, '{ES}') returning id", [tienda]);
    const c = await tx.query<{ id: string }>("insert into public.customers (store_id, first_name, email, phone) values ($1, 'Lucía', 'lucia@ejemplo.test', '+34612345678') returning id", [tienda]);
    return { variante: v.rows[0].id, tarifa: t.rows[0].id, cliente: c.rows[0].id };
  });
  return { db, ana, beto, tienda, tiendaBeto, ...datos };
}

type E = Awaited<ReturnType<typeof escenario>>;

const lineas = (e: E, n = 1) => JSON.stringify([{ variant_id: e.variante, quantity: n }]);

const guardarBorrador = (e: E, usuario = e.ana, id: string | null = null, tarifa: string | null = e.tarifa) =>
  comoUsuario(e.db, usuario, async (tx) =>
    (
      await tx.query<{ id: string }>("select public.guardar_borrador($1, $2, $3, $4, $5, null, $6, 'Llamar antes', '{tel}') as id", [
        e.tienda,
        id,
        lineas(e),
        tarifa,
        e.cliente,
        JSON.stringify(ENVIO),
      ])
    ).rows[0].id,
  );

const crearPedido = (e: E) =>
  comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, $3, $4, null, null, $5, true, '', '{}') as id", [
        e.tienda,
        lineas(e),
        e.tarifa,
        e.cliente,
        JSON.stringify(ENVIO),
      ])
    ).rows[0].id,
  );

const leer = async (db: PGlite, sql: string, p: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, p)).rows;

test("borrador: numeración propia, se edita y se convierte en pedido una sola vez", async () => {
  const e = await escenario();
  const id = await guardarBorrador(e, e.ana, null, null);
  const [b] = await leer(e.db, "select name, status from public.draft_orders where id = $1", [id]);
  assert.deepEqual(b, { name: "#B1", status: "open" });
  // Sin tarifa se guarda; al completarlo hace falta.
  const sinTarifa = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.completar_borrador($1, false)", [id])));
  assert.match(sinTarifa, /Elige una tarifa/);
  await guardarBorrador(e, e.ana, id);
  const pedido = await comoUsuario(e.db, e.ana, async (tx) => (await tx.query<{ id: string }>("select public.completar_borrador($1, true) as id", [id])).rows[0].id);
  const [o] = await leer(e.db, "select source_name, financial_status, total_cents::int as total, note from public.orders where id = $1", [pedido]);
  assert.deepEqual(o, { source_name: "draft", financial_status: "paid", total: 1500, note: "Llamar antes" });
  const [ev] = await leer(e.db, "select message from public.events where subject_id = $1 and kind = 'order.placed'", [pedido]);
  assert.match(String(ev.message), /borrador #B1/);
  const otra = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.completar_borrador($1, true)", [id])));
  assert.match(otra, /ya es un pedido/);
  const editar = await falla(guardarBorrador(e, e.ana, id));
  assert.match(editar, /ya se convirtió/);
});

test("borrador: aislado por tienda y solo se borran los abiertos", async () => {
  const e = await escenario();
  const id = await guardarBorrador(e);
  await comoUsuario(e.db, e.beto, async (tx) => {
    assert.equal((await tx.query("select id from public.draft_orders")).rows.length, 0);
  });
  const ajeno = await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.completar_borrador($1, false)", [id])));
  assert.match(ajeno, /Borrador no encontrado/);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.completar_borrador($1, false)", [id]));
  await comoUsuario(e.db, e.ana, (tx) => tx.query("delete from public.draft_orders where id = $1", [id]));
  assert.equal((await leer(e.db, "select id from public.draft_orders")).length, 1);
});

test("archivar y preparar en bloque, solo lo que lo admite", async () => {
  const e = await escenario();
  const a = await crearPedido(e);
  const b = await crearPedido(e);
  const c = await crearPedido(e);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, true)", [c]));
  const preparados = await comoUsuario(e.db, e.ana, async (tx) =>
    (await tx.query<{ n: number }>("select public.preparar_pedidos($1, $2) as n", [e.tienda, [a, b, c]])).rows[0].n,
  );
  assert.equal(preparados, 2);
  const archivados = await comoUsuario(e.db, e.ana, async (tx) =>
    (await tx.query<{ n: number }>("select public.archivar_pedidos($1, $2, true) as n", [e.tienda, [a, b, c]])).rows[0].n,
  );
  assert.equal(archivados, 2);
  const ajeno = await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.archivar_pedidos($1, $2, true)", [e.tienda, [a]])));
  assert.match(ajeno, /Tienda no encontrada/);
  // Beto no puede colar pedidos de Ana usando su propia tienda.
  const cruzado = await comoUsuario(e.db, e.beto, async (tx) =>
    (await tx.query<{ n: number }>("select public.archivar_pedidos($1, $2, false) as n", [e.tiendaBeto, [a, b]])).rows[0].n,
  );
  assert.equal(cruzado, 0);
});

test("RGPD: borrar un cliente anonimiza sus pedidos y conserva los importes", async () => {
  const e = await escenario();
  const pedido = await crearPedido(e);
  await guardarBorrador(e);
  const n = await comoUsuario(e.db, e.ana, async (tx) => (await tx.query<{ n: number }>("select public.borrar_cliente_rgpd($1) as n", [e.cliente])).rows[0].n);
  assert.equal(n, 1);
  const [o] = await leer(e.db, "select email, phone, customer_id, shipping_address, total_cents::int as total from public.orders where id = $1", [pedido]);
  assert.deepEqual(o, { email: null, phone: null, customer_id: null, shipping_address: { country_code: "ES" }, total: 1500 });
  const todo = JSON.stringify(await leer(e.db, "select * from public.orders")) + JSON.stringify(await leer(e.db, "select * from public.audit_log"));
  for (const dato of ["lucia@ejemplo.test", "612345678", "Mayor", "Pérez"]) assert.ok(!todo.includes(dato), `queda «${dato}»`);
  assert.equal((await leer(e.db, "select id from public.customers")).length, 0);
  assert.equal((await leer(e.db, "select id from public.draft_orders")).length, 0);
  const [ev] = await leer(e.db, "select kind from public.events where subject_id = $1 order by id desc limit 1", [pedido]);
  assert.equal(ev.kind, "order.anonymized");
});

test("RGPD: solo el dueño borra, y nadie con delete directo", async () => {
  const e = await escenario();
  await e.db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [e.tienda, e.beto]);
  const personal = await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.borrar_cliente_rgpd($1)", [e.cliente])));
  assert.match(personal, /Solo el dueño/);
  const directo = await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("delete from public.customers where id = $1", [e.cliente])));
  assert.match(directo, /permission denied/);
});

test("las exportaciones quedan registradas sin datos personales", async () => {
  const e = await escenario();
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.registrar_exportacion($1, 'customers', 12)", [e.tienda]));
  const [r] = await leer(e.db, "select action, diff from public.audit_log where action like 'export.%'");
  assert.deepEqual(r, { action: "export.customers", diff: { rows: 12 } });
  const ajeno = await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.registrar_exportacion($1, 'orders', 1)", [e.tienda])));
  assert.match(ajeno, /Tienda no encontrada/);
});
