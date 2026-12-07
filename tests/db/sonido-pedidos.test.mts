import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

// Cabecera de trama MPEG-1 capa III (0xFF 0xFB) seguida de relleno: basta para la comprobación de formato.
const mp3 = (n = 64) => new Uint8Array([0xff, 0xfb, 0x90, 0x64, ...new Array(n).fill(0)]);
const conId3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0]);

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const carla = await crearUsuario(db, "carla@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('Tienda Ana', 'tienda-ana') as id")).rows[0].id);
  await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [tienda, beto]);
  return { db, ana, beto, carla, tienda };
}

test("el dueño sube su MP3, todo el equipo lo lee y nadie de fuera", async () => {
  const e = await escenario();
  const datos = mp3();
  const sha = await comoUsuario(e.db, e.ana, async (tx) =>
    (await tx.query<{ s: string }>("select public.guardar_sonido_pedido($1, 'caja.mp3', $2, 3200) as s", [e.tienda, datos])).rows[0].s);
  assert.equal(sha, createHash("sha256").update(datos).digest("hex"));

  const leer = (u: string) => comoUsuario(e.db, u, async (tx) =>
    (await tx.query<{ file_name: string; size_bytes: number; duration_ms: number; data: Uint8Array }>("select file_name, size_bytes, duration_ms, data from public.store_order_sounds")).rows);
  const deBeto = await leer(e.beto);
  assert.equal(deBeto.length, 1);
  assert.equal(deBeto[0].file_name, "caja.mp3");
  assert.equal(deBeto[0].size_bytes, datos.length);
  assert.equal(deBeto[0].duration_ms, 3200);
  assert.deepEqual(new Uint8Array(deBeto[0].data), datos);
  assert.equal((await leer(e.carla)).length, 0);

  // Volver a subir sustituye; también vale un MP3 con etiqueta ID3.
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_sonido_pedido($1, 'otro.mp3', $2, null)", [e.tienda, conId3]));
  const [fila] = await leer(e.ana);
  assert.equal(fila.file_name, "otro.mp3");
  assert.equal(fila.duration_ms, null);

  const acciones = await e.db.query<{ action: string }>("select action from public.audit_log where resource = 'store_order_sound' order by id");
  assert.deepEqual(acciones.rows.map((r) => r.action), ["notifications.sound_upload", "notifications.sound_upload"]);

  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.quitar_sonido_pedido($1)", [e.tienda]));
  assert.equal((await leer(e.ana)).length, 0);
});

test("solo el dueño lo cambia y solo se aceptan MP3 de hasta 2 MB", async () => {
  const e = await escenario();
  const guardar = (u: string, datos: Uint8Array) =>
    comoUsuario(e.db, u, (tx) => tx.query("select public.guardar_sonido_pedido($1, 'x.mp3', $2, 1000)", [e.tienda, datos]));

  assert.match(await falla(guardar(e.beto, mp3())), /Solo el dueño/);
  assert.match(await falla(guardar(e.carla, mp3())), /Solo el dueño/);
  assert.match(await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select public.quitar_sonido_pedido($1)", [e.tienda]))), /Solo el dueño/);

  assert.match(await falla(guardar(e.ana, new Uint8Array(0))), /vacío/);
  // Un WAV (RIFF) o un texto no pasan.
  assert.match(await falla(guardar(e.ana, new TextEncoder().encode("RIFF....WAVEfmt "))), /no es un MP3/);
  assert.match(await falla(guardar(e.ana, new TextEncoder().encode("hola, soy un mp3"))), /no es un MP3/);
  const grande = new Uint8Array(2 * 1024 * 1024 + 1);
  grande.set([0xff, 0xfb, 0x90, 0x64]);
  assert.match(await falla(guardar(e.ana, grande)), /más de 2 MB/);

  // Nadie escribe la tabla directamente, ni siquiera el dueño.
  assert.match(
    await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("insert into public.store_order_sounds (store_id, file_name, size_bytes, sha256, data) values ($1, 'a.mp3', 4, repeat('0', 64), '\\xfffb9064')", [e.tienda]))),
    /permission denied/,
  );
});
