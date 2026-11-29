import assert from "node:assert/strict";
import { test } from "node:test";
import type { Transaction } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = async (usuario: string, slug: string) =>
    comoUsuario(db, usuario, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  return { db, ana, beto, tiendaAna: await tienda(ana, "tienda-ana"), tiendaBeto: await tienda(beto, "tienda-beto") };
}

async function crearProducto(
  tx: Transaction,
  tienda: string,
  p: { title: string; handle: string; vendor?: string; tags?: string[]; precio: number; comparacion?: number | null },
) {
  const prod = await tx.query<{ id: string }>(
    "insert into public.products (store_id, title, handle, vendor, tags, status) values ($1, $2, $3, $4, $5, 'active') returning id",
    [tienda, p.title, p.handle, p.vendor ?? "", p.tags ?? []],
  );
  const id = prod.rows[0].id;
  const v = await tx.query<{ id: string }>(
    "insert into public.product_variants (store_id, product_id, price_cents, compare_at_cents) values ($1, $2, $3, $4) returning id",
    [tienda, id, p.precio, p.comparacion ?? null],
  );
  return { id, variante: v.rows[0].id };
}

test("cada tienda nace con la ubicación «Principal»", async () => {
  const { db, ana } = await escenario();
  const r = await comoUsuario(db, ana, (tx) => tx.query<{ name: string }>("select name from public.inventory_locations"));
  assert.deepEqual(r.rows, [{ name: "Principal" }]);
});

test("aislamiento del catálogo entre tiendas", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  await comoUsuario(db, ana, (tx) => crearProducto(tx, tiendaAna, { title: "Camiseta", handle: "camiseta", precio: 1999 }));
  await comoUsuario(db, beto, async (tx) => {
    assert.equal((await tx.query("select id from public.products")).rows.length, 0);
    assert.equal((await tx.query("select id from public.product_variants")).rows.length, 0);
  });
  // Beto no puede crear productos en la tienda de Ana.
  const error = await falla(
    comoUsuario(db, beto, (tx) => crearProducto(tx, tiendaAna, { title: "Intruso", handle: "intruso", precio: 1 })),
  );
  assert.match(error, /row-level security/);
});

test("una variante no puede colgar de un producto de otra tienda", async () => {
  const { db, ana, beto, tiendaAna, tiendaBeto } = await escenario();
  const { id } = await comoUsuario(db, ana, (tx) => crearProducto(tx, tiendaAna, { title: "Taza", handle: "taza", precio: 900 }));
  void beto;
  // Incluso como superusuario (sin RLS), la clave foránea compuesta lo impide.
  const error = await falla(
    db.query("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 1)", [tiendaBeto, id]),
  );
  assert.match(error, /foreign key/);
});

test("validaciones del producto: handle, precio y estado", async () => {
  const { db, ana, tiendaAna } = await escenario();
  for (const handle of ["Mayus", "acaba-", "-empieza", "con espacio"]) {
    const e = await falla(comoUsuario(db, ana, (tx) => crearProducto(tx, tiendaAna, { title: "X", handle, precio: 1 })));
    assert.match(e, /check constraint/, handle);
  }
  const negativo = await falla(comoUsuario(db, ana, (tx) => crearProducto(tx, tiendaAna, { title: "X", handle: "x", precio: -1 })));
  assert.match(negativo, /check constraint/);
  await comoUsuario(db, ana, (tx) => crearProducto(tx, tiendaAna, { title: "Un solo carácter", handle: "a", precio: 1 }));
});

test("activar un producto fija published_at una sola vez", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const r = await tx.query<{ id: string; published_at: Date | null }>(
      "insert into public.products (store_id, title, handle) values ($1, 'Borrador', 'borrador') returning id, published_at",
      [tiendaAna],
    );
    assert.equal(r.rows[0].published_at, null);
    const act = await tx.query<{ published_at: Date }>(
      "update public.products set status = 'active' where id = $1 returning published_at",
      [r.rows[0].id],
    );
    assert.ok(act.rows[0].published_at instanceof Date);
  });
});

test("ajustar_inventario fija la cantidad y deja el apunte", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  const { variante, ubic } = await comoUsuario(db, ana, async (tx) => {
    const { variante } = await crearProducto(tx, tiendaAna, { title: "Gorra", handle: "gorra", precio: 1500 });
    const ubic = (await tx.query<{ id: string }>("select id from public.inventory_locations")).rows[0].id;
    await tx.query("select public.ajustar_inventario($1, $2, 10, 'initial')", [variante, ubic]);
    await tx.query("select public.ajustar_inventario($1, $2, 7)", [variante, ubic]);
    const nivel = await tx.query<{ available: number }>("select available from public.inventory_levels");
    assert.equal(nivel.rows[0].available, 7);
    const apuntes = await tx.query<{ delta: number; reason: string }>(
      "select delta, reason from public.inventory_adjustments order by id",
    );
    assert.deepEqual(apuntes.rows, [
      { delta: 10, reason: "initial" },
      { delta: -3, reason: "manual" },
    ]);
    return { variante, ubic };
  });

  // Escribir el nivel a mano no está permitido: solo por la función (que deja apunte).
  const directo = await falla(comoUsuario(db, ana, (tx) => tx.query("update public.inventory_levels set available = 999")));
  assert.match(directo, /permission denied/);

  // Otro usuario no puede ajustar existencias ajenas, aunque conozca los ids.
  const ajena = await falla(comoUsuario(db, beto, (tx) => tx.query("select public.ajustar_inventario($1, $2, 0)", [variante, ubic])));
  assert.match(ajena, /no encontrada/);
});

test("colecciones automáticas: todas las condiciones o cualquiera", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const ids = await comoUsuario(db, ana, async (tx) => ({
    rebajada: (await crearProducto(tx, tiendaAna, { title: "Sudadera negra", handle: "sudadera", vendor: "Konpi", tags: ["invierno"], precio: 3000, comparacion: 4500 })).id,
    cara: (await crearProducto(tx, tiendaAna, { title: "Abrigo", handle: "abrigo", vendor: "Konpi", tags: ["invierno"], precio: 12000 })).id,
    verano: (await crearProducto(tx, tiendaAna, { title: "Bañador", handle: "banador", vendor: "Otra", tags: ["verano"], precio: 2500 })).id,
  }));

  const miembros = async (disyuntiva: boolean, reglas: [string, string, string][]) =>
    comoUsuario(db, ana, async (tx) => {
      const c = await tx.query<{ id: string }>(
        "insert into public.collections (store_id, title, handle, kind, rules_disjunctive) values ($1, 'C', $2, 'smart', $3) returning id",
        [tiendaAna, `c-${Math.random().toString(36).slice(2, 8)}`, disyuntiva],
      );
      for (const [col, rel, cond] of reglas) {
        await tx.query(
          "insert into public.collection_rules (store_id, collection_id, \"column\", relation, condition) values ($1, $2, $3, $4, $5)",
          [tiendaAna, c.rows[0].id, col, rel, cond],
        );
      }
      await tx.query("select public.recalcular_colecciones($1)", [tiendaAna]);
      const r = await tx.query<{ product_id: string }>(
        "select product_id from public.collection_products where collection_id = $1 order by product_id",
        [c.rows[0].id],
      );
      return r.rows.map((x) => x.product_id).sort();
    });

  assert.deepEqual(await miembros(false, [["TAG", "EQUALS", "invierno"], ["VARIANT_PRICE", "LESS_THAN", "50"]]), [ids.rebajada]);
  assert.deepEqual(await miembros(true, [["TAG", "EQUALS", "verano"], ["IS_PRICE_REDUCED", "IS_SET", ""]]), [ids.rebajada, ids.verano].sort());
  assert.deepEqual(await miembros(false, [["VENDOR", "EQUALS", "konpi"], ["TITLE", "NOT_CONTAINS", "sudadera"]]), [ids.cara]);
  assert.deepEqual(await miembros(false, [["VARIANT_PRICE", "GREATER_THAN", "29,99"]]), [ids.rebajada, ids.cara].sort());
});

test("la matriz de reglas rechaza combinaciones sin sentido", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const error = await falla(
    comoUsuario(db, ana, async (tx) => {
      const c = await tx.query<{ id: string }>(
        "insert into public.collections (store_id, title, handle, kind) values ($1, 'C', 'c', 'smart') returning id",
        [tiendaAna],
      );
      await tx.query(
        "insert into public.collection_rules (store_id, collection_id, \"column\", relation, condition) values ($1, $2, 'TAG', 'GREATER_THAN', '5')",
        [tiendaAna, c.rows[0].id],
      );
    }),
  );
  assert.match(error, /check constraint/);
});

test("el panel no puede tocar las filas que puso una regla", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const { id } = await crearProducto(tx, tiendaAna, { title: "Gorro", handle: "gorro", tags: ["invierno"], precio: 1000 });
    const c = await tx.query<{ id: string }>(
      "insert into public.collections (store_id, title, handle, kind) values ($1, 'Invierno', 'invierno', 'smart') returning id",
      [tiendaAna],
    );
    await tx.query(
      "insert into public.collection_rules (store_id, collection_id, \"column\", relation, condition) values ($1, $2, 'TAG', 'EQUALS', 'invierno')",
      [tiendaAna, c.rows[0].id],
    );
    await tx.query("select public.recalcular_colecciones($1)", [tiendaAna]);
    const borradas = await tx.query("delete from public.collection_products where product_id = $1", [id]);
    assert.equal(borradas.affectedRows ?? 0, 0);
  });
});

test("crear y borrar productos queda en la auditoría", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const { id } = await crearProducto(tx, tiendaAna, { title: "Llavero", handle: "llavero", precio: 300 });
    await tx.query("delete from public.products where id = $1", [id]);
    const a = await tx.query<{ action: string }>(
      "select action from public.audit_log where resource = 'product' order by id",
    );
    assert.deepEqual(a.rows.map((r) => r.action), ["product.create", "product.delete"]);
  });
});
