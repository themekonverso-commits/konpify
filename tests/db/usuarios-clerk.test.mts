import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, falla } from "./base.mts";

const vincular = async (db: Awaited<ReturnType<typeof crearBase>>, clerk: string, email: string) =>
  (await db.query<{ id: string }>("select privado.vincular_usuario_clerk($1, $2) as id", [clerk, email])).rows[0].id;

test("la primera entrada crea el usuario interno y las siguientes lo reutilizan", async () => {
  const db = await crearBase();
  const id = await vincular(db, "user_2abcDEF123456789", "Ana@Ejemplo.test");
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(await vincular(db, "user_2abcDEF123456789", "ana@ejemplo.test"), id);
  const { rows } = await db.query<{ email: string }>("select email from auth.users where id = $1", [id]);
  assert.equal(rows[0].email, "ana@ejemplo.test");
});

test("una cuenta nueva de Clerk con el mismo correo recupera el usuario y sus tiendas", async () => {
  const db = await crearBase();
  const id = await vincular(db, "user_2viejaCuenta00001", "beto@ejemplo.test");
  await comoUsuario(db, id, (tx) => tx.query("select public.crear_tienda('Beto', 'tienda-beto')"));
  const nuevo = await vincular(db, "user_2nuevaCuenta00002", "beto@ejemplo.test");
  assert.equal(nuevo, id);
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from privado.usuarios_clerk where user_id = $1", [id]);
  assert.equal(rows[0].n, 1);
});

test("si el correo cambia en Clerk se actualiza, salvo que otro lo use", async () => {
  const db = await crearBase();
  const ana = await vincular(db, "user_2anaAnaAna000001", "ana@ejemplo.test");
  await vincular(db, "user_2caroCaro0000001", "caro@ejemplo.test");
  await vincular(db, "user_2anaAnaAna000001", "ana.nueva@ejemplo.test");
  await vincular(db, "user_2anaAnaAna000001", "caro@ejemplo.test");
  const { rows } = await db.query<{ email: string }>("select email from auth.users where id = $1", [ana]);
  assert.equal(rows[0].email, "ana.nueva@ejemplo.test");
});

test("rechaza identificadores raros y nadie del panel ni de la API puede llamarla", async () => {
  const db = await crearBase();
  assert.match(await falla(vincular(db, "no-es-clerk", "x@ejemplo.test")), /no válido/);
  const id = await vincular(db, "user_2alguien00000001", "x@ejemplo.test");
  assert.match(
    await falla(comoUsuario(db, id, (tx) => tx.query("select privado.vincular_usuario_clerk('user_2otro0000000001', 'y@ejemplo.test')"))),
    /permission denied/,
  );
  assert.match(await falla(comoUsuario(db, id, (tx) => tx.query("select * from privado.usuarios_clerk"))), /permission denied/);
});
