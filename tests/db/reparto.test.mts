import assert from "node:assert/strict";
import { test } from "node:test";

import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

const ENVIO = { first_name: "Lucía", address1: "C/ Feria 12", city: "Sevilla", zip: "41003", country_code: "ES" };

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('fruteria', 'fruteria') as id")).rows[0].id);
  const datos = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status) values ($1, 'Vaso', 'vaso', 'active') returning id", [tienda]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents) values ($1, $2, 1000) returning id", [tienda, p.rows[0].id]);
    const ubic = (await tx.query<{ id: string }>("select id from public.inventory_locations")).rows[0].id;
    await tx.query("select public.ajustar_inventario($1, $2, 50, 'initial')", [v.rows[0].id, ubic]);
    const c = await tx.query<{ id: string }>("insert into public.customers (store_id, first_name, email) values ($1, 'Lucía', 'lucia@ejemplo.test') returning id", [tienda]);
    const dom = await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Domicilio', 300, '{ES}') returning id", [tienda]);
    const rec = await tx.query<{ id: string }>("insert into public.shipping_rates (store_id, name, price_cents, country_codes) values ($1, 'Recogida en San Pablo', 0, '{ES}') returning id", [tienda]);
    const r1 = await tx.query<{ id: string }>("select public.guardar_repartidor($1, null, 'Paco', '600111222', 'Paco@Ejemplo.test', 'moto', true) as id", [tienda]);
    const r2 = await tx.query<{ id: string }>("select public.guardar_repartidor($1, null, 'Marta', null, 'marta@ejemplo.test', 'moto', true) as id", [tienda]);
    return { variante: v.rows[0].id, cliente: c.rows[0].id, domicilio: dom.rows[0].id, recogida: rec.rows[0].id, paco: r1.rows[0].id, marta: r2.rows[0].id };
  });
  // Los dos repartidores se conectan en la app: solo a los conectados se les asignan pedidos.
  for (const id of [datos.paco, datos.marta]) await db.query("select privado.reparto_conectar($1, $2, true)", [tienda, id]);
  return { db, ana, tienda, ...datos };
}
type E = Awaited<ReturnType<typeof escenario>>;

const crearPedido = (e: E, pagado: boolean, tarifa = e.domicilio) =>
  comoUsuario(e.db, e.ana, async (tx) =>
    (
      await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, $6, $3, null, null, $4, $5, '', '{}') as id", [
        e.tienda,
        JSON.stringify([{ variant_id: e.variante, quantity: 1 }]),
        e.cliente,
        JSON.stringify(ENVIO),
        pagado,
        tarifa,
      ])
    ).rows[0].id,
  );

const asignar = (e: E, pedido: string, repartidor: string, usuario = e.ana) =>
  comoUsuario(e.db, usuario, async (tx) => (await tx.query<{ id: string }>("select public.reparto_asignar($1, $2) as id", [pedido, repartidor])).rows[0].id);

/** Llama a una función privado.reparto_* como lo hace la API (conexión de servicio). */
const api = (e: E, fn: string, repartidor: string, id: string, ...extra: unknown[]) =>
  e.db.query(`select privado.reparto_${fn}($1, $2, $3${extra.map((_, i) => `, $${i + 4}`).join("")})`, [e.tienda, repartidor, id, ...extra]);

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (error) {
    return String((error as { code?: string }).code ?? "");
  }
  throw new Error("Se esperaba un error y no lo hubo.");
}

type Entrega = { status: string; route_id: string | null; position: number; collected_method: string | null; collected_amount_cents: string | number | null; reject_reason: string | null; fail_reason: string | null };
const entrega = async (e: E, id: string) => (await e.db.query<Entrega>("select * from public.deliveries where id = $1", [id])).rows[0];
const pedido = async (e: E, id: string) =>
  (await e.db.query<{ delivery_status: string | null; financial_status: string; fulfillment_status: string }>("select delivery_status, financial_status, fulfillment_status from public.orders where id = $1", [id])).rows[0];
const ruta = async (e: E, id: string) => (await e.db.query<{ status: string }>("select status from public.delivery_routes where id = $1", [id])).rows[0];
const sucesos = async (e: E, id: string) =>
  (await e.db.query<{ kind: string; critical: boolean; author_type: string }>("select kind, critical, author_type from public.events where subject_id = $1 order by id", [id])).rows;

test("pedido en efectivo: asignar → aceptar → iniciar → llegar → cobrar → entregar", async () => {
  const e = await escenario();
  const p = await crearPedido(e, false);
  const d = await asignar(e, p, e.paco);
  assert.equal((await entrega(e, d)).status, "asignada");
  assert.equal((await pedido(e, p)).delivery_status, null);

  await api(e, "aceptar", e.paco, d);
  let en = await entrega(e, d);
  assert.equal(en.status, "aceptada");
  assert.ok(en.route_id);
  assert.equal((await pedido(e, p)).delivery_status, "ready");
  assert.equal((await pedido(e, p)).fulfillment_status, "fulfilled");

  const n = (await e.db.query<{ n: number }>("select privado.reparto_iniciar_ruta($1, $2, $3) as n", [e.tienda, e.paco, en.route_id])).rows[0].n;
  assert.equal(n, 1);
  assert.equal((await entrega(e, d)).status, "en_camino");
  assert.equal((await pedido(e, p)).delivery_status, "on_the_way");
  assert.equal((await ruta(e, en.route_id!)).status, "en_curso");

  await api(e, "llegar", e.paco, d);
  assert.equal((await entrega(e, d)).status, "en_destino");
  assert.equal((await pedido(e, p)).delivery_status, "on_the_way");

  // sin cobro no se entrega
  assert.equal(await codigo(api(e, "entregar", e.paco, d)), "RP422");
  // el importe tiene que ser el total
  assert.match(await falla(api(e, "cobrar", e.paco, d, "efectivo", 5)), /no coincide/);
  assert.match(await falla(api(e, "cobrar", e.paco, d, "bizum", null)), /no válido/);

  await api(e, "cobrar", e.paco, d, "efectivo", 1300);
  en = await entrega(e, d);
  assert.equal(en.collected_method, "efectivo");
  assert.equal(Number(en.collected_amount_cents), 1300);
  assert.equal((await pedido(e, p)).financial_status, "paid");
  // repetir el mismo cobro no hace nada; cambiar el método, error
  await api(e, "cobrar", e.paco, d, "efectivo", null);
  assert.equal(await codigo(api(e, "cobrar", e.paco, d, "datafono", null)), "RP409");

  await api(e, "entregar", e.paco, d);
  assert.equal((await entrega(e, d)).status, "entregada");
  assert.equal((await pedido(e, p)).delivery_status, "delivered");
  assert.equal((await ruta(e, en.route_id!)).status, "terminada");
  await api(e, "entregar", e.paco, d); // repetir no rompe

  const s = await sucesos(e, p);
  for (const k of ["delivery.assigned", "delivery.accepted", "delivery.started", "delivery.arrived", "delivery.collected", "delivery.delivered", "payment.captured"]) {
    assert.ok(s.some((x) => x.kind === k), `falta el suceso ${k}`);
  }
  assert.equal(s.find((x) => x.kind === "delivery.assigned")!.author_type, "staff");
  assert.equal(s.find((x) => x.kind === "delivery.delivered")!.author_type, "api");
  assert.equal((await e.db.query("select 1 from public.order_transactions where order_id = $1 and kind = 'sale'", [p])).rows.length, 1);
});

test("pedido ya pagado: se entrega sin cobro y no admite cobrar", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  await api(e, "aceptar", e.paco, d);
  await e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, (await entrega(e, d)).route_id]);
  assert.equal(await codigo(api(e, "cobrar", e.paco, d, "datafono", null)), "RP409");
  await api(e, "entregar", e.paco, d);
  assert.equal((await pedido(e, p)).delivery_status, "delivered");
  assert.equal((await entrega(e, d)).collected_method, null);
});

test("transiciones que no tocan", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  assert.equal(await codigo(api(e, "llegar", e.paco, d)), "RP409");
  assert.equal(await codigo(api(e, "entregar", e.paco, d)), "RP409");
  assert.equal(await codigo(api(e, "fallar", e.paco, d, "No contesta")), "RP409");
  assert.equal(await codigo(api(e, "recoger", e.paco, d)), "RP409");
  await api(e, "aceptar", e.paco, d);
  await api(e, "aceptar", e.paco, d); // repetir no rompe
  assert.equal(await codigo(api(e, "cobrar", e.paco, d, "efectivo", null)), "RP409");
  const r = (await entrega(e, d)).route_id!;
  await e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, r]);
  assert.equal(await codigo(api(e, "aceptar", e.paco, d)), "RP409");
  assert.equal(await codigo(api(e, "rechazar", e.paco, d, "Me va mal")), "RP409");
  await api(e, "entregar", e.paco, d);
  assert.equal(await codigo(api(e, "fallar", e.paco, d, "tarde")), "RP409");
  assert.equal(await codigo(e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, r])), "RP409");
  assert.equal(await codigo(api(e, "aceptar", e.paco, "00000000-0000-4000-8000-00000000dead")), "P0002");
});

test("un repartidor no toca las entregas ni las rutas de otro; uno desactivado, ninguna", async () => {
  const e = await escenario();
  const p = await crearPedido(e, false);
  const d = await asignar(e, p, e.paco);
  for (const fn of ["aceptar", "llegar", "entregar", "recoger"]) assert.equal(await codigo(api(e, fn, e.marta, d)), "RP403", fn);
  assert.equal(await codigo(api(e, "rechazar", e.marta, d, "x")), "RP403");
  assert.equal(await codigo(api(e, "fallar", e.marta, d, "x")), "RP403");
  assert.equal(await codigo(api(e, "cobrar", e.marta, d, "efectivo", null)), "RP403");
  await api(e, "aceptar", e.paco, d);
  const r = (await entrega(e, d)).route_id!;
  assert.equal(await codigo(e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.marta, r])), "RP403");
  assert.equal(await codigo(e.db.query("select privado.reparto_reordenar($1, $2, $3, $4)", [e.tienda, e.marta, r, [d]])), "RP403");

  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_repartidor($1, $2, 'Paco', null, 'paco@ejemplo.test', 'moto', false)", [e.tienda, e.paco]));
  assert.equal(await codigo(e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, r])), "RP403");
  assert.equal(await codigo(api(e, "rechazar", e.paco, d, "x")), "RP403");
  // y no se le asignan pedidos nuevos
  assert.match(await falla(asignar(e, await crearPedido(e, true), e.paco)), /desactivado/);
});

test("solo se asignan pedidos a domicilio, vivos y sin entregar", async () => {
  const e = await escenario();
  const recogida = await crearPedido(e, true, e.recogida);
  assert.match(await falla(asignar(e, recogida, e.paco)), /a domicilio/);

  const cancelado = await crearPedido(e, false);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [cancelado]));
  assert.match(await falla(asignar(e, cancelado, e.paco)), /cancelado/);

  const entregado = await crearPedido(e, true);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cambiar_estado_entrega($1, 'delivered')", [entregado]));
  assert.match(await falla(asignar(e, entregado, e.paco)), /ya está entregado/);

  // masiva: se salta los que no se pueden
  const bueno = await crearPedido(e, true);
  const n = await comoUsuario(e.db, e.ana, async (tx) =>
    (await tx.query<{ n: number }>("select public.reparto_asignar_varios($1, $2, $3) as n", [e.tienda, [recogida, cancelado, entregado, bueno], e.marta])).rows[0].n);
  assert.equal(n, 1);
});

test("cambiar de repartidor cancela la entrega anterior; quitarlo deja el pedido libre", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  const d1 = await asignar(e, p, e.paco);
  assert.equal(await asignar(e, p, e.paco), d1); // repetir no duplica
  await api(e, "aceptar", e.paco, d1);
  const d2 = await asignar(e, p, e.marta);
  assert.notEqual(d2, d1);
  assert.equal((await entrega(e, d1)).status, "cancelada");
  assert.equal((await entrega(e, d2)).status, "asignada");
  assert.equal(await codigo(api(e, "llegar", e.paco, d1)), "RP409");

  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.reparto_desasignar($1)", [p]));
  assert.equal((await entrega(e, d2)).status, "cancelada");
  assert.equal((await e.db.query("select 1 from public.deliveries where order_id = $1 and status in ('asignada','aceptada','en_camino','en_destino')", [p])).rows.length, 0);
  assert.equal((await sucesos(e, p)).filter((x) => x.kind === "delivery.unassigned").length, 2);
});

test("rechazar pide motivo, avisa como crítico y deja el pedido sin repartidor ni cambio de paso", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  assert.match(await falla(api(e, "rechazar", e.paco, d, "  ")), /motivo/);
  await api(e, "rechazar", e.paco, d, "Moto averiada");
  const en = await entrega(e, d);
  assert.equal(en.status, "rechazada");
  assert.equal(en.reject_reason, "Moto averiada");
  assert.equal((await pedido(e, p)).delivery_status, null);
  assert.equal((await sucesos(e, p)).find((x) => x.kind === "delivery.rejected")!.critical, true);
  // se puede volver a asignar, incluso al mismo
  const d2 = await asignar(e, p, e.paco);
  assert.notEqual(d2, d);
});

test("«No entregado»: el pedido sigue En camino, suceso crítico y la ruta se cierra", async () => {
  const e = await escenario();
  const p = await crearPedido(e, false);
  const d = await asignar(e, p, e.paco);
  await api(e, "aceptar", e.paco, d);
  const r = (await entrega(e, d)).route_id!;
  await e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, r]);
  assert.match(await falla(api(e, "fallar", e.paco, d, "")), /motivo/);
  await api(e, "fallar", e.paco, d, "No contesta");
  assert.equal((await entrega(e, d)).status, "fallida");
  assert.equal((await entrega(e, d)).fail_reason, "No contesta");
  const o = await pedido(e, p);
  assert.equal(o.delivery_status, "on_the_way");
  assert.equal(o.financial_status, "pending");
  assert.equal((await sucesos(e, p)).find((x) => x.kind === "delivery.failed")!.critical, true);
  assert.equal((await ruta(e, r)).status, "terminada");
});

test("ruta de tres pedidos: orden, reordenar, pedidos añadidos después y cierre", async () => {
  const e = await escenario();
  const ps = [await crearPedido(e, true), await crearPedido(e, true), await crearPedido(e, true)];
  const ds: string[] = [];
  for (const p of ps) {
    const d = await asignar(e, p, e.paco);
    await api(e, "aceptar", e.paco, d);
    ds.push(d);
  }
  const r = (await entrega(e, ds[0])).route_id!;
  assert.deepEqual(await Promise.all(ds.map(async (d) => (await entrega(e, d)).position)), [0, 1, 2]);
  assert.ok((await Promise.all(ds.map((d) => entrega(e, d)))).every((x) => x.route_id === r));

  const reordenar = (ids: string[]) => e.db.query("select privado.reparto_reordenar($1, $2, $3, $4)", [e.tienda, e.paco, r, ids]);
  assert.match(await falla(reordenar([ds[0], ds[1]])), /todas las paradas/);
  assert.match(await falla(reordenar([ds[0], ds[1], ds[1]])), /todas las paradas/);
  await reordenar([ds[2], ds[0], ds[1]]);
  assert.deepEqual(await Promise.all(ds.map(async (d) => (await entrega(e, d)).position)), [1, 2, 0]);

  const n = (await e.db.query<{ n: number }>("select privado.reparto_iniciar_ruta($1, $2, $3) as n", [e.tienda, e.paco, r])).rows[0].n;
  assert.equal(n, 3);
  for (const p of ps) assert.equal((await pedido(e, p)).delivery_status, "on_the_way");

  // un pedido aceptado con la ruta en curso entra en la misma ruta y sale al volver a iniciar
  const extra = await crearPedido(e, true);
  const dx = await asignar(e, extra, e.paco);
  await api(e, "aceptar", e.paco, dx);
  assert.equal((await entrega(e, dx)).route_id, r);
  assert.equal((await entrega(e, dx)).position, 3);
  assert.equal((await e.db.query<{ n: number }>("select privado.reparto_iniciar_ruta($1, $2, $3) as n", [e.tienda, e.paco, r])).rows[0].n, 1);

  for (const d of [...ds, dx]) {
    assert.equal((await ruta(e, r)).status, "en_curso");
    await api(e, "entregar", e.paco, d);
  }
  assert.equal((await ruta(e, r)).status, "terminada");

  // la siguiente entrega abre una ruta nueva
  const otro = await asignar(e, await crearPedido(e, true), e.paco);
  await api(e, "aceptar", e.paco, otro);
  assert.notEqual((await entrega(e, otro)).route_id, r);
  // una ruta en borrador sin aceptadas no se puede iniciar
  await api(e, "rechazar", e.paco, otro, "Fin de turno");
  assert.equal(await codigo(e.db.query("select privado.reparto_iniciar_ruta($1, $2, $3)", [e.tienda, e.paco, (await entrega(e, otro)).route_id])), "RP409");
});

test("con «Listo al recoger», aceptar no cambia el paso; lo cambia «Lo tengo en mano»", async () => {
  const e = await escenario();
  await comoUsuario(e.db, e.ana, (tx) =>
    tx.query("select public.guardar_ajustes_reparto($1, 'recoger', 'https://clerk.ejemplo.test', 'https://clerk.ejemplo.test/.well-known/jwks.json', '{https://reparto.ejemplo.test}', 'Cocina', 37.4, -5.96)", [e.tienda]));
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  await api(e, "aceptar", e.paco, d);
  assert.equal((await pedido(e, p)).delivery_status, null);
  await api(e, "recoger", e.paco, d);
  assert.equal((await pedido(e, p)).delivery_status, "ready");
  await api(e, "recoger", e.paco, d);
});

test("el reparto nunca hace retroceder el paso que ya puso la tienda", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cambiar_estado_entrega($1, 'on_the_way')", [p]));
  const d = await asignar(e, p, e.paco);
  await api(e, "aceptar", e.paco, d);
  assert.equal((await pedido(e, p)).delivery_status, "on_the_way");
});

test("vincular: une la cuenta de Clerk por email una sola vez y solo a repartidores activos", async () => {
  const e = await escenario();
  const vincular = (clerk: string, email: string | null) =>
    e.db.query<{ id: string }>("select privado.reparto_vincular($1, $2, $3) as id", [e.tienda, clerk, email]);
  assert.equal((await vincular("user_paco", "PACO@ejemplo.test")).rows[0].id, e.paco);
  assert.equal((await vincular("user_paco", null)).rows[0].id, e.paco);
  // otra cuenta con el mismo email no se queda el sitio
  assert.equal(await codigo(vincular("user_impostor", "paco@ejemplo.test")), "RP403");
  assert.equal(await codigo(vincular("user_nadie", "nadie@ejemplo.test")), "RP403");
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_repartidor($1, $2, 'Marta', null, 'marta@ejemplo.test', 'moto', false)", [e.tienda, e.marta]));
  assert.equal(await codigo(vincular("user_marta", "marta@ejemplo.test")), "RP403");
  // cambiar el email desvincula
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_repartidor($1, $2, 'Paco', null, 'paco2@ejemplo.test', 'moto', true)", [e.tienda, e.paco]));
  assert.equal(await codigo(vincular("user_paco", null)), "RP403");
  assert.match(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_repartidor($1, null, 'Otro', null, 'PACO2@ejemplo.test', 'moto', true)", [e.tienda]))), /Ya hay un repartidor/);
});

test("aislamiento entre tiendas y permisos", async () => {
  const e = await escenario();
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  const eva = await crearUsuario(e.db, "eva@ejemplo.test");
  const otra = await comoUsuario(e.db, eva, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('otra', 'otra') as id")).rows[0].id);
  const suyo = await comoUsuario(e.db, eva, async (tx) => (await tx.query<{ id: string }>("select public.guardar_repartidor($1, null, 'Luis', null, 'luis@ejemplo.test', 'moto', true) as id", [otra])).rows[0].id);

  // otra tienda no ve ni toca nada
  assert.equal((await comoUsuario(e.db, eva, (tx) => tx.query("select 1 from public.deliveries"))).rows.length, 0);
  assert.equal((await comoUsuario(e.db, eva, (tx) => tx.query("select 1 from public.couriers"))).rows.length, 1);
  assert.match(await falla(asignar(e, p, suyo, eva)), /no encontrado/i);
  assert.match(await falla(comoUsuario(e.db, eva, (tx) => tx.query("select public.reparto_desasignar($1)", [p]))), /no encontrado/i);
  assert.match(await falla(comoUsuario(e.db, eva, (tx) => tx.query("select public.guardar_repartidor($1, null, 'X', null, 'x@ejemplo.test', 'moto', true)", [e.tienda]))), /no encontrada/i);
  // un repartidor de otra tienda no se asigna a un pedido de esta
  assert.match(await falla(asignar(e, p, suyo)), /Repartidor no encontrado/);
  // la entrega de esta tienda no existe para la API de la otra
  assert.equal(await codigo(e.db.query("select privado.reparto_aceptar($1, $2, $3)", [otra, e.paco, d])), "P0002");
  // nadie escribe las tablas a mano ni llama a las funciones internas
  assert.ok(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("update public.deliveries set status = 'entregada' where id = $1", [d]))));
  assert.ok(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("insert into public.couriers (store_id, name, email) values ($1, 'X', 'x@ejemplo.test')", [e.tienda]))));
  assert.ok(await falla(comoUsuario(e.db, e.ana, (tx) => tx.query("select privado.reparto_entregar($1, $2, $3)", [e.tienda, e.paco, d]))));
  assert.ok(await falla(comoUsuario(e.db, null, (tx) => tx.query("select 1 from public.couriers"))));
  // los ajustes son cosa del dueño
  const beto = await crearUsuario(e.db, "beto@ejemplo.test");
  await e.db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')", [e.tienda, beto]);
  assert.match(await falla(comoUsuario(e.db, beto, (tx) => tx.query("select public.guardar_ajustes_reparto($1, 'aceptar', null, null, '{}', null, null, null)", [e.tienda]))), /dueño/);
  assert.equal(await asignar(e, p, e.paco, beto), d); // el equipo sí asigna
});

test("avisos a la app (webhooks) y borrado de pedidos", async () => {
  const e = await escenario();
  await e.db.query(
    "insert into public.webhook_endpoints (store_id, url, secret_enc, topics) values ($1, 'https://reparto.ejemplo.test/api/konpify', 'x', '{deliveries/assigned,deliveries/unassigned,deliveries/updated}')",
    [e.tienda],
  );
  const p = await crearPedido(e, true);
  const d = await asignar(e, p, e.paco);
  const avisos = async () => (await e.db.query<{ topic: string; payload: Record<string, unknown> }>("select topic, payload from public.webhook_deliveries where topic like 'deliveries/%' order by id")).rows;
  let a = await avisos();
  assert.equal(a.length, 1);
  assert.equal(a[0].topic, "deliveries/assigned");
  assert.deepEqual(Object.keys(a[0].payload).sort(), ["courier_id", "id", "occurred_at", "status", "store_id", "topic"]);
  assert.equal(a[0].payload.id, d);

  await asignar(e, p, e.marta);
  a = await avisos();
  assert.deepEqual(a.map((x) => x.topic), ["deliveries/assigned", "deliveries/unassigned", "deliveries/assigned"]);

  // cancelar el pedido cancela la entrega viva y avisa al repartidor
  const viva = (await e.db.query<{ id: string }>("select id from public.deliveries where order_id = $1 and status = 'asignada'", [p])).rows[0].id;
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', true, false)", [p]));
  assert.equal((await entrega(e, viva)).status, "cancelada");
  assert.equal((await avisos()).at(-1)!.topic, "deliveries/unassigned");
  assert.equal(await codigo(api(e, "aceptar", e.marta, viva)), "RP409");

  // eliminar el pedido se lleva sus entregas
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.eliminar_pedidos($1, $2)", [e.tienda, [p]]));
  assert.equal((await e.db.query("select 1 from public.deliveries where order_id = $1", [p])).rows.length, 0);
});

test("solo se asignan pedidos a repartidores conectados", async () => {
  const e = await escenario();
  assert.equal((await e.db.query<{ online: boolean }>("select privado.reparto_conectar($1, $2, false) as online", [e.tienda, e.paco])).rows[0].online, false);
  assert.match(await falla(asignar(e, await crearPedido(e, true), e.paco)), /desconectado/);
  const yo = (await e.db.query<{ yo: { courier: { online: boolean } } }>("select privado.reparto_yo($1, $2) as yo", [e.tienda, e.paco])).rows[0].yo;
  assert.equal(yo.courier.online, false);
  await e.db.query("select privado.reparto_conectar($1, $2, true)", [e.tienda, e.paco]);
  assert.ok(await asignar(e, await crearPedido(e, true), e.paco));
  // un repartidor desactivado no puede conectarse
  await comoUsuario(e.db, e.ana, (tx) => tx.query("select public.guardar_repartidor($1, $2, 'Marta', null, 'marta@ejemplo.test', 'moto', false)", [e.tienda, e.marta]));
  assert.match(await falla(e.db.query("select privado.reparto_conectar($1, $2, true)", [e.tienda, e.marta])), /no encontrado/);
});
