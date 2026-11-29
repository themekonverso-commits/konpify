import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const eva = await crearUsuario(db, "eva@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crear(ana, "tienda-ana");
  await crear(beto, "tienda-beto");
  // Eva es del equipo de Ana.
  await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tienda, eva]);
  const guardar = (u: string, nombre: string, store = tienda) =>
    comoUsuario(db, u, async (tx) =>
      (await tx.query<{ id: string }>("insert into public.saved_reports (store_id, name, definition) values ($1, $2, $3) returning id", [store, nombre, JSON.stringify({ conjunto: "ventas" })])).rows[0].id,
    );
  return { db, ana, eva, beto, tienda, guardar };
}

test("los informes guardados son del equipo y de nadie más", async () => {
  const { db, ana, eva, beto, tienda, guardar } = await escenario();
  const id = await guardar(ana, "Mis ventas");
  const creador = (await db.query<{ created_by: string }>("select created_by from public.saved_reports where id = $1", [id])).rows[0].created_by;
  assert.equal(creador, ana);
  // Eva (equipo) lo ve, lo cambia y lo puede borrar; Beto no lo ve ni lo toca.
  const visibles = (u: string) => comoUsuario(db, u, async (tx) => (await tx.query("select id from public.saved_reports")).rows.length);
  assert.equal(await visibles(eva), 1);
  assert.equal(await visibles(beto), 0);
  await comoUsuario(db, eva, (tx) => tx.query("update public.saved_reports set name = 'Ventas del equipo' where id = $1", [id]));
  const cambiado = await comoUsuario(db, beto, async (tx) => (await tx.query("update public.saved_reports set name = 'x' where id = $1 returning id", [id])).rows.length);
  assert.equal(cambiado, 0);
  assert.match(await falla(guardar(beto, "Intruso", tienda)), /row-level security/);
  // No se puede fingir otro creador ni cambiar de tienda.
  assert.match(await falla(comoUsuario(db, ana, (tx) => tx.query("insert into public.saved_reports (store_id, name, definition, created_by) values ($1, 'x', '{}', $2)", [tienda, eva]))), /permission denied/);
  assert.match(await falla(comoUsuario(db, ana, (tx) => tx.query("update public.saved_reports set store_id = gen_random_uuid() where id = $1", [id]))), /permission denied/);
});

test("forma y tamaño de la definición", async () => {
  const { db, ana, tienda } = await escenario();
  const insertar = (nombre: string, def: string) => comoUsuario(db, ana, (tx) => tx.query("insert into public.saved_reports (store_id, name, definition) values ($1, $2, $3)", [tienda, nombre, def]));
  assert.match(await falla(insertar("  ", "{}")), /check constraint/);
  assert.match(await falla(insertar("Lista", "[1,2]")), /check constraint/);
  assert.match(await falla(insertar("Enorme", JSON.stringify({ x: "a".repeat(17000) }))), /check constraint/);
});

test("fijados y última visualización: de cada persona", async () => {
  const { db, ana, eva, beto, tienda, guardar } = await escenario();
  const id = await guardar(ana, "Mis ventas");
  const llamar = (u: string, sql: string, p: unknown[]) => comoUsuario(db, u, (tx) => tx.query(sql, p));
  await llamar(ana, "select public.fijar_informe($1, 'ventas-por-producto', true)", [tienda]);
  await llamar(ana, "select public.registrar_vista_informe($1, $2)", [tienda, id]);
  await llamar(eva, "select public.registrar_vista_informe($1, 'ventas-por-producto')", [tienda]);
  const mias = (u: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ report_key: string; pinned: boolean; visto: boolean }>("select report_key, pinned, last_viewed_at is not null as visto from public.report_preferences order by report_key")).rows);
  assert.deepEqual(await mias(ana), [
    { report_key: id, pinned: false, visto: true },
    { report_key: "ventas-por-producto", pinned: true, visto: false },
  ]);
  assert.deepEqual(await mias(eva), [{ report_key: "ventas-por-producto", pinned: false, visto: true }]);
  // Beto no puede apuntar nada en la tienda de Ana ni registrar un informe guardado que no existe.
  assert.match(await falla(llamar(beto, "select public.fijar_informe($1, 'ventas-por-producto', true)", [tienda])), /Tienda no encontrada/);
  assert.match(await falla(llamar(ana, "select public.registrar_vista_informe($1, gen_random_uuid()::text)", [tienda])), /Informe no encontrado/);
  assert.match(await falla(llamar(ana, "select public.fijar_informe($1, 'Mayúsculas; drop', true)", [tienda])), /check constraint/);
  // Las preferencias no se escriben directamente.
  assert.match(await falla(llamar(ana, "insert into public.report_preferences (store_id, report_key) values ($1, 'x')", [tienda])), /permission denied/);
  // Al borrar el informe, se van sus preferencias.
  await llamar(eva, "delete from public.saved_reports where id = $1", [id]);
  assert.deepEqual(await mias(ana), [{ report_key: "ventas-por-producto", pinned: true, visto: false }]);
});
