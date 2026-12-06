import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

function comoAnon<T>(db: PGlite, fn: (tx: Parameters<Parameters<PGlite["transaction"]>[0]>[0]) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true)");
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-ana', 'tienda-ana') as id")).rows[0].id);
  await comoUsuario(db, ana, (tx) => tx.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tienda, beto])).catch(() => null);
  const crear = (u: string, tipo: string, clave: string) =>
    comoUsuario(db, u, (tx) => tx.query("select public.crear_clave_api($1, $2, 'Asistente', 'kp_mcp_abcd', $3)", [tienda, tipo, hash(clave)]));
  return { db, ana, beto, tienda, crear };
}

const verificarMcp = (db: PGlite, clave: string) =>
  comoAnon(db, async (tx) => (await tx.query<{ store_id: string; user_id: string; scopes: string[] }>("select * from public.verificar_clave_mcp($1)", [hash(clave)])).rows);

test("las claves MCP actúan como su creador y tienen el alcance pedido", async () => {
  const e = await escenario();
  await e.crear(e.ana, "mcp_read", "kp_mcp_lectura");
  await e.crear(e.ana, "mcp_write", "kp_mcp_escritura");
  const [l] = await verificarMcp(e.db, "kp_mcp_lectura");
  assert.equal(l.user_id, e.ana);
  assert.equal(l.store_id, e.tienda);
  assert.deepEqual(l.scopes, ["mcp:read"]);
  const [w] = await verificarMcp(e.db, "kp_mcp_escritura");
  assert.deepEqual(w.scopes, ["mcp:read", "mcp:write"]);
});

test("una clave MCP no sirve en la API pública ni una de lectura en el MCP", async () => {
  const e = await escenario();
  await e.crear(e.ana, "mcp_write", "kp_mcp_x");
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.crear_clave_api($1, 'read', 'Web', 'kp_read_abcd', $2)", [e.tienda, hash("kp_read_x")]));
  const publica = await comoAnon(e.db, async (tx) => (await tx.query("select * from public.verificar_clave_api($1)", [hash("kp_mcp_x")])).rows);
  assert.equal(publica.length, 0);
  assert.equal((await verificarMcp(e.db, "kp_read_x")).length, 0);
});

test("solo el dueño crea claves MCP y dejan de valer si se revocan o su creador sale de la tienda", async () => {
  const e = await escenario();
  assert.match(await falla(e.crear(e.beto, "mcp_write", "kp_mcp_beto")), /dueño/);
  await e.crear(e.ana, "mcp_read", "kp_mcp_rev");
  const [{ id }] = (await comoUsuario(e.db, e.ana, (tx) => tx.query<{ id: string }>("select id from public.api_keys where kind = 'mcp'"))).rows;
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.revocar_clave_api($1)", [id]));
  assert.equal((await verificarMcp(e.db, "kp_mcp_rev")).length, 0);

  await e.crear(e.ana, "mcp_read", "kp_mcp_fuera");
  await e.db.query("delete from public.store_members where user_id = $1", [e.ana]);
  assert.equal((await verificarMcp(e.db, "kp_mcp_fuera")).length, 0);
});

test("registrar_accion_mcp deja la acción en la auditoría con su autor", async () => {
  const e = await escenario();
  await comoUsuario(e.db, e.ana, (tx) =>
    tx.query("select public.registrar_accion_mcp($1, 'cambiar_precio', 'variant', 'v1', '{\"antes\":1}')", [e.tienda]),
  );
  const filas = (await comoUsuario(e.db, e.ana, (tx) => tx.query<{ action: string; actor_id: string }>("select action, actor_id from public.audit_log where action like 'mcp.%'"))).rows;
  assert.deepEqual(filas, [{ action: "mcp.cambiar_precio", actor_id: e.ana }]);
  const intruso = await crearUsuario(e.db, "intruso@ejemplo.test");
  assert.match(await falla(comoUsuario(e.db, intruso, (tx) => tx.query("select public.registrar_accion_mcp($1, 'x_y', 'variant', 'v', '{}')", [e.tienda]))), /no encontrada/);
});
