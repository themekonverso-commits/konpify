import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario } from "./base.mts";

// Las líneas del cálculo (checkout de Stripe, pedidos, carrito) llevan la imagen de su variante;
// sin imagen propia, la primera del producto. Antes todas llevaban la primera del producto.
test("la imagen de cada línea es la de su variante, y si no tiene, la primera del producto", async () => {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('Tienda', 'tienda-ana') as id")).rows[0].id);

  const q = async <T,>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
  const [{ id: producto }] = await q<{ id: string }>(
    "insert into public.products (store_id, title, handle, status) values ($1, 'Helado', 'helado', 'active') returning id",
    [tienda],
  );
  const medio = async (url: string, pos: number) => {
    const [m] = await q<{ id: string }>("insert into public.media (store_id, url) values ($1, $2) returning id", [tienda, url]);
    await q("insert into public.product_media (store_id, product_id, media_id, position) values ($1, $2, $3, $4)", [tienda, producto, m.id, pos]);
    return m.id;
  };
  await medio("https://ejemplo.test/portada.webp", 0);
  const choco = await medio("https://ejemplo.test/chocolate.webp", 1);
  const variante = async (titulo: string, media: string | null) =>
    (
      await q<{ id: string }>(
        "insert into public.product_variants (store_id, product_id, title, price_cents, media_id) values ($1, $2, $3, 150, $4) returning id",
        [tienda, producto, titulo, media],
      )
    )[0].id;
  const conImagen = await variante("Chocolate", choco);
  const sinImagen = await variante("Vainilla", null);

  const [{ r }] = await q<{ r: { lines: { variant_id: string; image_url: string }[] } }>(
    "select privado.calcular_pedido($1, $2::jsonb, null, null, false, false) as r",
    [tienda, JSON.stringify([{ variant_id: conImagen, quantity: 1 }, { variant_id: sinImagen, quantity: 1 }])],
  );
  const url = (id: string) => r.lines.find((l) => l.variant_id === id)?.image_url;
  assert.equal(url(conImagen), "https://ejemplo.test/chocolate.webp");
  assert.equal(url(sinImagen), "https://ejemplo.test/portada.webp");
});
