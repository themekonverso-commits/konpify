import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const HASH_A = "a".repeat(64);

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tiendaAna = await comoUsuario(db, ana, async (tx) => {
    const r = await tx.query<{ id: string }>("select public.crear_tienda('Tienda de Ana', 'tienda-ana') as id");
    return r.rows[0].id;
  });
  return { db, ana, beto, tiendaAna };
}

test("crear_tienda deja al usuario como dueño y registra la acción", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, async (tx) => {
    const t = await tx.query<{ name: string; slug: string }>("select name, slug from public.stores");
    assert.deepEqual(t.rows, [{ name: "Tienda de Ana", slug: "tienda-ana" }]);
    const m = await tx.query<{ role: string }>("select role from public.store_members where store_id = $1", [tiendaAna]);
    assert.equal(m.rows[0].role, "owner");
    const a = await tx.query<{ action: string }>("select action from public.audit_log");
    assert.deepEqual(a.rows.map((r) => r.action), ["store.create"]);
  });
});

test("aislamiento: un usuario no ve ni toca la tienda de otro", async () => {
  const { db, beto, tiendaAna } = await escenario();
  await comoUsuario(db, beto, async (tx) => {
    assert.equal((await tx.query("select * from public.stores")).rows.length, 0);
    assert.equal((await tx.query("select * from public.store_members")).rows.length, 0);
    assert.equal((await tx.query("select * from public.audit_log")).rows.length, 0);
    const r = await tx.query("update public.stores set name = 'Robada' where id = $1", [tiendaAna]);
    assert.equal(r.affectedRows ?? 0, 0);
  });
  const nombre = await db.query<{ name: string }>("select name from public.stores where id = $1", [tiendaAna]);
  assert.equal(nombre.rows[0].name, "Tienda de Ana");
});

test("anónimo no ve nada ni puede crear tiendas", async () => {
  const { db } = await escenario();
  const error = await falla(comoUsuario(db, null, (tx) => tx.query("select * from public.stores")));
  assert.match(error, /permission denied/);
  const error2 = await falla(comoUsuario(db, null, (tx) => tx.query("select public.crear_tienda('X', 'xxx')")));
  assert.match(error2, /permission denied/);
});

test("el dueño edita la configuración pero no el contador de pedidos", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, (tx) =>
    tx.query("update public.stores set name = 'Ana Shop', currency = 'USD' where id = $1", [tiendaAna]),
  );
  const error = await falla(
    comoUsuario(db, ana, (tx) => tx.query("update public.stores set next_order_number = 1 where id = $1", [tiendaAna])),
  );
  assert.match(error, /permission denied/);
});

test("validaciones de slug", async () => {
  const { db, ana } = await escenario();
  // Las mayúsculas y los espacios de los extremos se normalizan, no se rechazan.
  await comoUsuario(db, ana, (tx) => tx.query("select public.crear_tienda('Mayus', '  Mayus  ')"));
  const normalizado = await db.query<{ slug: string }>("select slug from public.stores where name = 'Mayus'");
  assert.equal(normalizado.rows[0].slug, "mayus");

  for (const malo of ["ab", "-empieza", "con espacio", "acaba-", "ñandu", "a".repeat(41)]) {
    const error = await falla(comoUsuario(db, ana, (tx) => tx.query("select public.crear_tienda('X', $1)", [malo])));
    assert.match(error, /check constraint|violates/, `slug «${malo}» debería fallar`);
  }
  const repetido = await falla(comoUsuario(db, ana, (tx) => tx.query("select public.crear_tienda('Otra', 'tienda-ana')")));
  assert.match(repetido, /duplicate key|unique/);
});

test("claves de API: solo el dueño, el hash nunca es legible y revocar deja rastro", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  const clave = await comoUsuario(db, ana, async (tx) => {
    const r = await tx.query<{ id: string }>(
      "select public.crear_clave_api($1, 'read', 'Web', 'kp_read_abcd12', $2) as id",
      [tiendaAna, HASH_A],
    );
    return r.rows[0].id;
  });

  await comoUsuario(db, ana, async (tx) => {
    const r = await tx.query<{ prefix: string; scopes: string[] }>("select prefix, scopes from public.api_keys");
    assert.deepEqual(r.rows, [{ prefix: "kp_read_abcd12", scopes: ["catalog:read", "events:write"] }]);
  });
  const hash = await falla(comoUsuario(db, ana, (tx) => tx.query("select key_hash from public.api_keys")));
  assert.match(hash, /permission denied/);

  const ajena = await falla(
    comoUsuario(db, beto, (tx) =>
      tx.query("select public.crear_clave_api($1, 'server', 'X', 'kp_srv_abcd12', $2)", [tiendaAna, "b".repeat(64)]),
    ),
  );
  assert.match(ajena, /Solo el dueño/);
  const revocarAjena = await falla(comoUsuario(db, beto, (tx) => tx.query("select public.revocar_clave_api($1)", [clave])));
  assert.match(revocarAjena, /no encontrada/);

  await comoUsuario(db, ana, (tx) => tx.query("select public.revocar_clave_api($1)", [clave]));
  const estado = await db.query<{ revocada: boolean }>("select revoked_at is not null as revocada from public.api_keys");
  assert.equal(estado.rows[0].revocada, true);
  const acciones = await db.query<{ action: string }>("select action from public.audit_log order by id");
  assert.deepEqual(acciones.rows.map((r) => r.action), ["store.create", "api_key.create", "api_key.revoke"]);
});

test("clave de visitas: solo puede registrar eventos", async () => {
  const { db, ana, tiendaAna } = await escenario();
  await comoUsuario(db, ana, (tx) =>
    tx.query("select public.crear_clave_api($1, 'public', 'Web', 'kp_pub_abcd12', $2)", [tiendaAna, HASH_A]),
  );
  const r = await comoUsuario(db, ana, (tx) => tx.query<{ kind: string; scopes: string[] }>("select kind, scopes from public.api_keys"));
  assert.deepEqual(r.rows, [{ kind: "public", scopes: ["events:write"] }]);
  const prefijoMalo = await falla(
    comoUsuario(db, ana, (tx) => tx.query("select public.crear_clave_api($1, 'public', 'X', 'kp_xyz_abcd12', $2)", [tiendaAna, "c".repeat(64)])),
  );
  assert.match(prefijoMalo, /check constraint|violates/);
});

test("un miembro staff ve la tienda pero no las claves ni la auditoría", async () => {
  const { db, beto, tiendaAna } = await escenario();
  await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tiendaAna, beto]);
  await comoUsuario(db, beto, async (tx) => {
    assert.equal((await tx.query("select * from public.stores")).rows.length, 1);
    assert.equal((await tx.query("select id from public.api_keys")).rows.length, 0);
    assert.equal((await tx.query("select id from public.audit_log")).rows.length, 0);
    const r = await tx.query("update public.stores set name = 'Staff' where id = $1", [tiendaAna]);
    assert.equal(r.affectedRows ?? 0, 0);
  });
});
