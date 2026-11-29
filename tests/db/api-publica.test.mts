import assert from "node:assert/strict";
import { test } from "node:test";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

/** Igual que la API: rol anon con la tienda de la clave en los claims. */
function comoApi<T>(db: PGlite, tienda: string, fn: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon", kp_store: tienda })]);
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tiendaAna = await crear(ana, "tienda-ana");
  const tiendaBeto = await crear(beto, "tienda-beto");

  await comoUsuario(db, ana, async (tx) => {
    for (const [titulo, handle, estado] of [
      ["Activo", "activo", "active"],
      ["Borrador", "borrador", "draft"],
      ["Oculto", "oculto", "unlisted"],
      ["Archivado", "archivado", "archived"],
    ]) {
      const p = await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status) values ($1, $2, $3, $4) returning id",
        [tiendaAna, titulo, handle, estado],
      );
      await tx.query(
        "insert into public.product_variants (store_id, product_id, price_cents, cost_cents) values ($1, $2, 1999, 800)",
        [tiendaAna, p.rows[0].id],
      );
    }
    const pub = await tx.query<{ id: string }>(
      "insert into public.metafield_definitions (store_id, owner_type, key, name, type) values ($1, 'PRODUCT', 'material', 'Material', 'single_line_text_field') returning id",
      [tiendaAna],
    );
    const priv = await tx.query<{ id: string }>(
      "insert into public.metafield_definitions (store_id, owner_type, key, name, type, storefront_access) values ($1, 'PRODUCT', 'proveedor_interno', 'Interno', 'single_line_text_field', false) returning id",
      [tiendaAna],
    );
    const activo = (await tx.query<{ id: string }>("select id from public.products where handle = 'activo'")).rows[0].id;
    for (const [def, valor] of [
      [pub.rows[0].id, "Algodón"],
      [priv.rows[0].id, "Fábrica X, margen 60 %"],
    ]) {
      await tx.query(
        "insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value) values ($1, $2, '', $3, '', '', '', $4)",
        [tiendaAna, def, activo, valor],
      );
    }
    const mo = await tx.query<{ id: string }>(
      "insert into public.metaobject_definitions (store_id, type, name) values ($1, 'faq', 'FAQ') returning id",
      [tiendaAna],
    );
    for (const [handle, estado] of [
      ["publicada", "active"],
      ["borrador", "draft"],
    ]) {
      await tx.query("insert into public.metaobjects (store_id, definition_id, handle, status) values ($1, $2, $3, $4)", [
        tiendaAna,
        mo.rows[0].id,
        handle,
        estado,
      ]);
    }
  });
  await comoUsuario(db, beto, async (tx) => {
    const p = await tx.query<{ id: string }>(
      "insert into public.products (store_id, title, handle, status) values ($1, 'De Beto', 'de-beto', 'active') returning id",
      [tiendaBeto],
    );
    await tx.query("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 500)", [tiendaBeto, p.rows[0].id]);
  });
  return { db, ana, tiendaAna, tiendaBeto };
}

test("la API solo ve productos activos u ocultos de su tienda", async () => {
  const { db, tiendaAna } = await escenario();
  const handles = await comoApi(db, tiendaAna, async (tx) =>
    (await tx.query<{ handle: string }>("select handle from public.products order by handle")).rows.map((r) => r.handle),
  );
  assert.deepEqual(handles, ["activo", "oculto"]);
  const variantes = await comoApi(db, tiendaAna, async (tx) => (await tx.query("select id from public.product_variants")).rows.length);
  assert.equal(variantes, 2);
});

test("sin tienda en los claims no se ve nada", async () => {
  const { db } = await escenario();
  const n = await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    return (await tx.query("select id from public.products")).rows.length;
  });
  assert.equal(n, 0);
});

test("el coste por artículo nunca es legible desde la API", async () => {
  const { db, tiendaAna } = await escenario();
  const e = await falla(comoApi(db, tiendaAna, (tx) => tx.query("select cost_cents from public.product_variants")));
  assert.match(e, /permission denied/);
  const contador = await falla(comoApi(db, tiendaAna, (tx) => tx.query("select next_order_number from public.stores")));
  assert.match(contador, /permission denied/);
});

test("metacampos: solo los de definiciones con acceso desde la tienda", async () => {
  const { db, tiendaAna } = await escenario();
  const valores = await comoApi(db, tiendaAna, async (tx) =>
    (await tx.query<{ value: string }>("select value from public.metafields")).rows.map((r) => r.value),
  );
  assert.deepEqual(valores, ["Algodón"]);
});

test("metaobjetos: solo entradas activas", async () => {
  const { db, tiendaAna } = await escenario();
  const handles = await comoApi(db, tiendaAna, async (tx) =>
    (await tx.query<{ handle: string }>("select handle from public.metaobjects")).rows.map((r) => r.handle),
  );
  assert.deepEqual(handles, ["publicada"]);
});

test("la API no puede escribir nada", async () => {
  const { db, tiendaAna } = await escenario();
  const e = await falla(comoApi(db, tiendaAna, (tx) => tx.query("update public.products set title = 'X'")));
  assert.match(e, /permission denied/);
  const e2 = await falla(comoApi(db, tiendaAna, (tx) => tx.query("select * from public.api_keys")));
  assert.match(e2, /permission denied/);
});

test("verificar_clave_api: devuelve la tienda solo con el hash correcto y sin revocar", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const hash = "c".repeat(64);
  const id = await comoUsuario(db, ana, async (tx) =>
    (await tx.query<{ id: string }>("select public.crear_clave_api($1, 'read', 'Web', 'kp_read_abcdef', $2) as id", [tiendaAna, hash])).rows[0].id,
  );
  const verificar = (h: string) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return (await tx.query<{ store_id: string; kind: string }>("select store_id, kind from public.verificar_clave_api($1)", [h])).rows;
    });
  assert.deepEqual(await verificar(hash), [{ store_id: tiendaAna, kind: "read" }]);
  assert.deepEqual(await verificar("d".repeat(64)), []);
  assert.deepEqual(await verificar("no-es-un-hash"), []);
  await comoUsuario(db, ana, (tx) => tx.query("select public.revocar_clave_api($1)", [id]));
  assert.deepEqual(await verificar(hash), []);
});

test("webhooks: un cambio de producto encola un aviso sin datos personales y sin duplicados", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    await tx.query("insert into public.webhook_endpoints (store_id, url, secret_enc, topics) values ($1, 'https://tienda.test/hook', 'x', $2)", [
      tiendaAna,
      ["products/update", "products/create"],
    ]);
    const p = (await tx.query<{ id: string }>("select id from public.products where handle = 'activo'")).rows[0].id;
    await tx.query("update public.products set title = 'Activo 2' where id = $1", [p]);
    await tx.query("update public.product_variants set price_cents = 2499 where product_id = $1", [p]);
  });
  const avisos = await db.query<{ topic: string; payload: Record<string, string> }>("select topic, payload from public.webhook_deliveries");
  assert.equal(avisos.rows.length, 1, "el producto y su variante generan un solo aviso pendiente");
  assert.equal(avisos.rows[0].topic, "products/update");
  assert.deepEqual(Object.keys(avisos.rows[0].payload).sort(), ["handle", "id", "occurred_at", "store_id", "topic"]);
});

test("los avisos son solo para el dueño y el secreto no es legible", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, (tx) =>
    tx.query("insert into public.webhook_endpoints (store_id, url, secret_enc, topics) values ($1, 'https://tienda.test/hook', 'cifrado', $2)", [
      tiendaAna,
      ["products/update"],
    ]),
  );
  const e = await falla(comoUsuario(db, ana, (tx) => tx.query("select secret_enc from public.webhook_endpoints")));
  assert.match(e, /permission denied/);
});
