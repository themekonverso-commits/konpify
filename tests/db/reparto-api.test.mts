import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const ENVIO = { first_name: "Lucía", last_name: "Gil", address1: "C/ Feria 12", address2: "Piso 2, Puerta B", city: "Sevilla", zip: "41003", country_code: "ES", phone: "+34600999888" };

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('fruteria', 'fruteria') as id")).rows[0].id);
  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status) values ($1, 'Vaso', 'vaso', 'active') returning id", [tienda]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 1000) returning id", [tienda, p.rows[0].id]);
    const ubic = (await tx.query<{ id: string }>("select id from public.inventory_locations")).rows[0].id;
    await tx.query("select public.ajustar_inventario($1, $2, 50, 'initial')", [v.rows[0].id, ubic]);
    const dom = await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Domicilio', 300, '{ES}') returning id", [tienda]);
    const r1 = await tx.query<{ id: string }>("select public.guardar_repartidor($1, null, 'Paco', '600111222', 'paco@ejemplo.test', 'moto', true) as id", [tienda]);
    const r2 = await tx.query<{ id: string }>("select public.guardar_repartidor($1, null, 'Marta', null, 'marta@ejemplo.test', 'moto', true) as id", [tienda]);
    return { variante: v.rows[0].id, domicilio: dom.rows[0].id, paco: r1.rows[0].id, marta: r2.rows[0].id };
  });
  // Los dos repartidores se conectan en la app: solo a los conectados se les asignan pedidos.
  for (const id of [datos.paco, datos.marta]) await db.query("select privado.reparto_conectar($1, $2, true)", [tienda, id]);
  return { db, ana, tienda, ...datos };
}
type E = Awaited<ReturnType<typeof escenario>>;

async function pedidoEnEfectivo(e: E) {
  const id = await comoUsuario(e.db, e.ana, async (tx) =>
    (await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, $3, null, null, '+34600999888', $4, false, $5, '{}') as id", [
      e.tienda, JSON.stringify([{ variant_id: e.variante, quantity: 2 }]), e.domicilio, JSON.stringify(ENVIO), "Vaso 1: Mediano · Frutas: fresa",
    ])).rows[0].id);
  await e.db.query(`update public.orders set custom_attributes = '[{"key":"paga_con","value":"50,00 €"},{"key":"cambio","value":"27,00 €"}]' where id = $1`, [id]);
  return id;
}
const asignar = (e: E, pedido: string, repartidor: string) =>
  comoUsuario(e.db, e.ana, async (tx) => (await tx.query<{ id: string }>("select public.reparto_asignar($1, $2) as id", [pedido, repartidor])).rows[0].id);
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const entregas = async (e: E, repartidor: string, filtro = "activas") =>
  (await e.db.query<{ j: J[] }>("select privado.reparto_entregas($1, $2, $3) as j", [e.tienda, repartidor, filtro])).rows[0].j;
const una = async (e: E, repartidor: string, id: string) =>
  (await e.db.query<{ j: J }>("select privado.reparto_entrega($1, $2, $3) as j", [e.tienda, repartidor, id])).rows[0].j;

test("la clave de la app de reparto solo tiene el alcance «reparto»", async () => {
  const e = await escenario();
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.crear_clave_api($1, 'server_reparto', 'App de reparto', 'kp_srv_abcd', $2)", [e.tienda, hash("kp_srv_reparto")]));
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.crear_clave_api($1, 'server', 'Web', 'kp_srv_efgh', $2)", [e.tienda, hash("kp_srv_web")]));
  const ver = async (c: string) =>
    (await e.db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return tx.query<{ kind: string; scopes: string[]; store_id: string }>("select * from public.verificar_clave_api($1)", [hash(c)]);
    })).rows[0];
  const r = await ver("kp_srv_reparto");
  assert.equal(r.kind, "server");
  assert.deepEqual(r.scopes, ["reparto"]);
  assert.equal(r.store_id, e.tienda);
  assert.ok(!(await ver("kp_srv_web")).scopes.includes("reparto"));
  assert.match(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.crear_clave_api($1, 'reparto', 'X', 'kp_srv_ijkl', $2)", [e.tienda, hash("x")]))), /no válido/);
});

test("antes de aceptar no sale ningún dato del cliente; después sí; 2 horas tras entregar, ya no", async () => {
  const e = await escenario();
  const p = await pedidoEnEfectivo(e);
  const d = await asignar(e, p, e.paco);

  let [j] = await entregas(e, e.paco);
  assert.equal(j.id, d);
  assert.equal(j.status, "asignada");
  assert.equal(j.details_visible, false);
  assert.deepEqual(j.area, { zip: "41003", city: "Sevilla" });
  assert.equal(j.items_count, 2);
  assert.equal(j.total_cents, 2300);
  assert.equal(j.payment.to_collect_cents, 2300);
  assert.equal(j.payment.method, null);
  assert.equal(j.payment.pays_with, "50,00 €");
  assert.equal(j.payment.change, "27,00 €");
  for (const k of ["customer", "address", "note", "line_items", "custom_attributes"]) assert.ok(!(k in j), `no debe salir ${k}`);
  const texto = JSON.stringify(j);
  for (const secreto of ["Lucía", "Feria", "600999888", "fresa"]) assert.ok(!texto.includes(secreto), `se ha colado ${secreto}`);

  await e.db.query("select privado.reparto_aceptar($1, $2, $3)", [e.tienda, e.paco, d]);
  j = await una(e, e.paco, d);
  assert.equal(j.details_visible, true);
  assert.deepEqual(j.customer, { name: "Lucía Gil", phone: "+34600999888" });
  assert.equal(j.address.address1, "C/ Feria 12");
  assert.equal(j.address.address2, "Piso 2, Puerta B");
  assert.match(j.note, /fresa/);
  assert.deepEqual(j.line_items, [{ title: "Vaso", variant_title: null, quantity: 2 }]);

  // otro repartidor no la ve ni en su lista ni por id
  assert.deepEqual(await entregas(e, e.marta), []);
  assert.match(await falla(una(e, e.marta, d)), /no es tuyo/);

  const ruta = (await e.db.query<{ j: J }>("select privado.reparto_ruta($1, $2) as j", [e.tienda, e.paco])).rows[0].j;
  assert.equal(ruta.status, "borrador");
  assert.equal(ruta.stops.length, 1);
  assert.equal(ruta.stops[0].customer.name, "Lucía Gil");
  assert.equal((await e.db.query<{ j: J | null }>("select privado.reparto_ruta($1, $2) as j", [e.tienda, e.marta])).rows[0].j, null);

  await e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, ruta.id]);
  await e.db.query("select privado.reparto_cobrar($1, $2, $3, 'efectivo', null)", [e.tienda, e.paco, d]);
  await e.db.query("select privado.reparto_entregar($1, $2, $3)", [e.tienda, e.paco, d]);

  // recién entregada: aún se ven los datos y sale en «hoy», no en «activas»
  assert.deepEqual(await entregas(e, e.paco), []);
  [j] = await entregas(e, e.paco, "hoy");
  assert.equal(j.status, "entregada");
  assert.equal(j.details_visible, true);
  assert.equal(j.payment.paid, true);
  assert.equal(j.payment.collected_method, "efectivo");
  assert.equal(j.payment.to_collect_cents, 0);

  // pasadas 2 horas, ni nombre ni teléfono ni dirección
  await e.db.query("update public.deliveries set closed_at = now() - interval '2 hours 1 minute' where id = $1", [d]);
  j = await una(e, e.paco, d);
  assert.equal(j.details_visible, false);
  assert.ok(!JSON.stringify(j).includes("Lucía") && !JSON.stringify(j).includes("Feria") && !JSON.stringify(j).includes("600999888"));
});

test("una entrega rechazada o cancelada deja de enseñar los datos al momento", async () => {
  const e = await escenario();
  const d = await asignar(e, await pedidoEnEfectivo(e), e.paco);
  await e.db.query("select privado.reparto_aceptar($1, $2, $3)", [e.tienda, e.paco, d]);
  await e.db.query("select privado.reparto_rechazar($1, $2, $3, 'Moto averiada')", [e.tienda, e.paco, d]);
  const j = await una(e, e.paco, d);
  assert.equal(j.status, "rechazada");
  assert.equal(j.details_visible, false);
  assert.ok(!("customer" in j));
  assert.deepEqual(await entregas(e, e.paco, "hoy"), []);
});

test("«yo» devuelve el repartidor y los ajustes; el panel ve las entregas en curso sin datos del cliente", async () => {
  const e = await escenario();
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_ajustes_reparto($1, 'recoger', 'https://c.ejemplo.test', 'https://c.ejemplo.test/jwks', '{}', 'Cocina San Pablo', 37.4, -5.96)", [e.tienda]));
  const yo = (await e.db.query<{ j: J }>("select privado.reparto_yo($1, $2) as j", [e.tienda, e.paco])).rows[0].j;
  assert.equal(yo.courier.name, "Paco");
  assert.equal(yo.store.ready_on, "recoger");
  assert.deepEqual(yo.store.start, { label: "Cocina San Pablo", lat: 37.4, lng: -5.96 });

  const d = await asignar(e, await pedidoEnEfectivo(e), e.paco);
  const filas = (await comoUsuario(e.db, e.ana, (tx) => tx.query<J>("select * from public.reparto_en_curso($1)", [e.tienda]))).rows;
  assert.equal(filas.length, 1);
  assert.equal(filas[0].delivery_id, d);
  assert.equal(filas[0].courier_name, "Paco");
  const eva = await crearUsuario(e.db, "eva@ejemplo.test");
  assert.match(await falla(comoUsuario(e.db, eva, (tx) => tx.query("select * from public.reparto_en_curso($1)", [e.tienda]))), /no encontrada/i);
});

test("ganancias: cada entrega hecha guarda el pago vigente; cambiarlo no toca lo ganado; «No entregado» no se paga", async () => {
  const e = await escenario();
  const ruta = async (r: string) => (await e.db.query<{ j: J }>("select privado.reparto_ruta($1, $2) as j", [e.tienda, r])).rows[0].j;
  const ganancias = async (r: string) =>
    (await e.db.query<{ g: J }>("select privado.reparto_ganancias($1, $2, now() - interval '30 days') as g", [e.tienda, r])).rows[0].g;
  const pago = (cents: number) => comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_pago_repartidor($1, $2)", [e.tienda, cents]));
  const hasta = async (accion: "entregar" | "fallar") => {
    const d = await asignar(e, await pedidoEnEfectivo(e), e.paco);
    await e.db.query("select privado.reparto_aceptar($1, $2, $3)", [e.tienda, e.paco, d]);
    await e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, (await ruta(e.paco)).id]);
    if (accion === "entregar") {
      await e.db.query("select privado.reparto_cobrar($1, $2, $3, 'efectivo', null)", [e.tienda, e.paco, d]);
      await e.db.query("select privado.reparto_entregar($1, $2, $3)", [e.tienda, e.paco, d]);
    } else await e.db.query("select privado.reparto_fallar($1, $2, $3, 'Ausente')", [e.tienda, e.paco, d]);
    return d;
  };

  // Sin pago fijado, una entrega gana 0.
  await hasta("entregar");
  await pago(299);
  const d2 = await hasta("entregar");
  await hasta("fallar");
  await pago(350);
  await hasta("entregar");

  const g = await ganancias(e.paco);
  assert.equal(g.fee_cents, 350);
  assert.equal(g.currency, "EUR");
  assert.deepEqual(g.deliveries.map((x: J) => x.fee_cents).sort(), [0, 299, 350]);
  assert.equal(g.deliveries.find((x: J) => x.id === d2).fee_cents, 299);
  // Sin datos del cliente: solo pedido, zona, hora e importe.
  for (const x of g.deliveries) assert.deepEqual(Object.keys(x).sort(), ["area", "delivered_at", "fee_cents", "id", "order"]);
  assert.deepEqual(g.deliveries[0].area, { zip: "41003", city: "Sevilla" });
  // Marta no ve lo de Paco.
  assert.deepEqual((await ganancias(e.marta)).deliveries, []);

  // Solo el dueño fija el pago, y dentro de los límites.
  const otro = await crearUsuario(e.db, "otro@ejemplo.test");
  assert.match(await falla(comoUsuario(e.db, otro, (tx) => tx.query("select public.guardar_pago_repartidor($1, 100)", [e.tienda]))), /dueño/);
  assert.match(await falla(pago(-1)), /entre 0 y 1.000/);
});
