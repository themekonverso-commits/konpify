import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const webp = readFileSync(new URL("../fixtures/imagen-37x21.webp", import.meta.url));
const png = readFileSync(new URL("../fixtures/imagen-37x21.png", import.meta.url));

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-ana', 'tienda-ana') as id")).rows[0].id);
  return { db, ana, beto, tienda };
}

type Fila = { id: string; mime: string; nuevo: boolean };

test("un miembro sube una imagen; la misma otra vez devuelve el mismo id", async () => {
  const e = await escenario();
  const subir = (b: Buffer) => comoUsuario(e.db, e.ana, async (tx) => (await tx.query<Fila>("select * from public.subir_archivo($1, $2, 37, 21)", [e.tienda, b])).rows[0]);
  const a = await subir(webp);
  assert.equal(a.mime, "image/webp");
  assert.equal(a.nuevo, true);
  const b = await subir(webp);
  assert.deepEqual(b, { ...a, nuevo: false });
  const c = await subir(png);
  assert.notEqual(c.id, a.id);
  const f = (await e.db.query<{ size_bytes: number; width: number; created_by: string }>("select size_bytes, width, created_by from public.uploaded_files where id = $1", [a.id])).rows[0];
  assert.deepEqual(f, { size_bytes: webp.length, width: 37, created_by: e.ana });
});

test("rechaza archivos que no son imágenes y a quien no es de la tienda", async () => {
  const e = await escenario();
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
  assert.match(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select * from public.subir_archivo($1, $2, null, null)", [e.tienda, svg]))), /no es una imagen/);
  assert.match(await falla(comoUsuario(e.db, e.beto, (tx) => tx.query("select * from public.subir_archivo($1, $2, null, null)", [e.tienda, webp]))), /no encontrada/);
  // Nadie lee la tabla directamente: la sirve la ruta pública con el rol del servidor.
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select * from public.subir_archivo($1, $2, null, null)", [e.tienda, webp]));
  await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select bytes from public.uploaded_files")));
  await falla(comoUsuario(e.db, null, (tx) => tx.query("select bytes from public.uploaded_files")));
});
