import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = async (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tiendaAna = await tienda(ana, "tienda-ana");
  const tiendaBeto = await tienda(beto, "tienda-beto");
  const { producto, definicion } = await comoUsuario(db, ana, async (tx) => {
    const producto = (
      await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status) values ($1, 'Taza', 'taza', 'active') returning id",
        [tiendaAna],
      )
    ).rows[0].id;
    await tx.query("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 900)", [tiendaAna, producto]);
    const definicion = (
      await tx.query<{ id: string }>(
        `insert into public.metafield_definitions (store_id, owner_type, key, name, type, use_as_collection_condition)
         values ($1, 'PRODUCT', 'material', 'Material', 'single_line_text_field', true) returning id`,
        [tiendaAna],
      )
    ).rows[0].id;
    return { producto, definicion };
  });
  return { db, ana, beto, tiendaAna, tiendaBeto, producto, definicion };
}

test("el valor hereda namespace, key y tipo de su definición", async () => {
  const { db, ana, tiendaAna, producto, definicion } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const r = await tx.query<{ namespace: string; key: string; type: string; owner_type: string }>(
      `insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value)
       values ($1, $2, 'COLLECTION', $3, 'trampa', 'otra', 'json', 'cerámica') returning namespace, key, type, owner_type`,
      [tiendaAna, definicion, producto],
    );
    assert.deepEqual(r.rows[0], { namespace: "custom", key: "material", type: "single_line_text_field", owner_type: "PRODUCT" });
  });
});

test("el dueño tiene que existir en la misma tienda", async () => {
  const { db, ana, tiendaAna, definicion } = await escenario();
  const error = await falla(
    comoUsuario(db, ana, (tx) =>
      tx.query(
        `insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value)
         values ($1, $2, 'PRODUCT', gen_random_uuid(), 'x', 'x', 'x', 'y')`,
        [tiendaAna, definicion],
      ),
    ),
  );
  assert.match(error, /no existe en esta tienda/);
});

test("borrar el producto borra sus metacampos", async () => {
  const { db, ana, tiendaAna, producto, definicion } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    await tx.query(
      `insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value)
       values ($1, $2, 'PRODUCT', $3, '', '', '', 'cerámica')`,
      [tiendaAna, definicion, producto],
    );
    await tx.query("delete from public.products where id = $1", [producto]);
  });
  const quedan = await db.query("select id from public.metafields");
  assert.equal(quedan.rows.length, 0);
});

test("el tipo de una definición no se puede cambiar", async () => {
  const { db, ana, definicion } = await escenario();
  const error = await falla(
    comoUsuario(db, ana, (tx) => tx.query("update public.metafield_definitions set type = 'json' where id = $1", [definicion])),
  );
  assert.match(error, /no se pueden cambiar/);
  // El nombre sí.
  await comoUsuario(db, ana, (tx) => tx.query("update public.metafield_definitions set name = 'Material principal' where id = $1", [definicion]));
});

test("tipos e identificadores no válidos se rechazan", async () => {
  const { db, ana, tiendaAna } = await escenario();
  for (const [key, tipo] of [["bien", "list.boolean"], ["bien", "texto"], ["Mal Key", "boolean"], ["x", "boolean"]]) {
    const e = await falla(
      comoUsuario(db, ana, (tx) =>
        tx.query("insert into public.metafield_definitions (store_id, owner_type, key, name, type) values ($1, 'PRODUCT', $2, 'N', $3)", [
          tiendaAna,
          key,
          tipo,
        ]),
      ),
    );
    assert.match(e, /check constraint/, `${key} ${tipo}`);
  }
  const condicionCliente = await falla(
    comoUsuario(db, ana, (tx) =>
      tx.query(
        "insert into public.metafield_definitions (store_id, owner_type, key, name, type, use_as_collection_condition) values ($1, 'CUSTOMER', 'vip', 'VIP', 'boolean', true)",
        [tiendaAna],
      ),
    ),
  );
  assert.match(condicionCliente, /check constraint/);
});

test("aislamiento de definiciones y metaobjetos", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const d = await tx.query<{ id: string }>(
      "insert into public.metaobject_definitions (store_id, type, name) values ($1, 'faq', 'Preguntas frecuentes') returning id",
      [tiendaAna],
    );
    await tx.query(
      "insert into public.metaobjects (store_id, definition_id, handle, display_name, \"values\") values ($1, $2, 'envios', '¿Cuánto tarda?', '{\"pregunta\":\"¿Cuánto tarda?\"}')",
      [tiendaAna, d.rows[0].id],
    );
  });
  await comoUsuario(db, beto, async (tx) => {
    assert.equal((await tx.query("select id from public.metafield_definitions")).rows.length, 0);
    assert.equal((await tx.query("select id from public.metaobject_definitions")).rows.length, 0);
    assert.equal((await tx.query("select id from public.metaobjects")).rows.length, 0);
  });
});

test("colección automática por metacampo", async () => {
  const { db, ana, tiendaAna, producto, definicion } = await escenario();
  const miembros = await comoUsuario(db, ana, async (tx) => {
    const otro = (
      await tx.query<{ id: string }>(
        "insert into public.products (store_id, title, handle, status) values ($1, 'Vaso', 'vaso', 'active') returning id",
        [tiendaAna],
      )
    ).rows[0].id;
    for (const [dueno, valor] of [
      [producto, "Cerámica esmaltada"],
      [otro, "Vidrio"],
    ]) {
      await tx.query(
        "insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value) values ($1, $2, '', $3, '', '', '', $4)",
        [tiendaAna, definicion, dueno, valor],
      );
    }
    const c = await tx.query<{ id: string }>(
      "insert into public.collections (store_id, title, handle, kind) values ($1, 'Cerámica', 'ceramica', 'smart') returning id",
      [tiendaAna],
    );
    await tx.query(
      `insert into public.collection_rules (store_id, collection_id, "column", relation, condition, metafield_definition_id)
       values ($1, $2, 'PRODUCT_METAFIELD_DEFINITION', 'CONTAINS', 'cerámica', $3)`,
      [tiendaAna, c.rows[0].id, definicion],
    );
    await tx.query("select public.recalcular_colecciones($1)", [tiendaAna]);
    return (await tx.query<{ product_id: string }>("select product_id from public.collection_products where collection_id = $1", [c.rows[0].id])).rows;
  });
  assert.deepEqual(miembros, [{ product_id: producto }]);
});

test("una regla de metacampo exige su definición", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const e = await falla(
    comoUsuario(db, ana, async (tx) => {
      const c = await tx.query<{ id: string }>(
        "insert into public.collections (store_id, title, handle, kind) values ($1, 'X', 'x', 'smart') returning id",
        [tiendaAna],
      );
      await tx.query(
        "insert into public.collection_rules (store_id, collection_id, \"column\", relation, condition) values ($1, $2, 'PRODUCT_METAFIELD_DEFINITION', 'EQUALS', 'a')",
        [tiendaAna, c.rows[0].id],
      );
    }),
  );
  assert.match(e, /check constraint/);
});
