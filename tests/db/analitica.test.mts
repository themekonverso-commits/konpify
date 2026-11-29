import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { comoUsuario, crearBase, crearUsuario, falla } from "./base.mts";

function comoApi<T>(db: PGlite, tienda: string, fn: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon", kp_store: tienda })]);
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

const evento = (db: PGlite, tienda: string, sesion: string, tipo = "page_view", utm: object | null = null, extra: object = {}) =>
  comoApi(db, tienda, async (tx) =>
    (
      await tx.query<{ r: string }>("select public.registrar_evento_sesion($1, $2, $3) as r", [
        sesion,
        tipo,
        JSON.stringify({ ruta: "/productos/camiseta", referente: "instagram.com", utm, dispositivo: "mobile", ...extra }),
      ])
    ).rows[0].r,
  );

async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crear = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  return { db, ana, beto, tiendaAna: await crear(ana, "tienda-ana"), tiendaBeto: await crear(beto, "tienda-beto") };
}

const hoy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

const metricas = (db: PGlite, usuario: string, tienda: string, desde = hoy(), hasta = hoy()) =>
  comoUsuario(db, usuario, async (tx) =>
    (
      await tx.query<{
        r: {
          actual: { ventas_cents: number; pedidos: number; sesiones: number; sesiones_con_pedido: number };
          anterior: { sesiones: number };
          en_vivo: number;
          serie: { dia: string; sesiones: number }[];
        };
      }>("select public.metricas_panel($1, $2::date, $3::date) as r", [tienda, desde, hasta])
    ).rows[0].r,
  );

test("una sesión acumula eventos y guarda solo lo mínimo", async () => {
  const { db, tiendaAna } = await escenario();
  const s = randomUUID();
  assert.equal(await evento(db, tiendaAna, s, "page_view", { source: "ig", medium: "social", term: "no-se-guarda", email: "x@y.z" }), "ok");
  await evento(db, tiendaAna, s, "page_view");
  await evento(db, tiendaAna, s, "cart_viewed");
  const fila = (await db.query<Record<string, unknown>>("select * from public.storefront_sessions where id = $1", [s])).rows[0];
  assert.equal(fila.page_views, 2);
  assert.equal(fila.reached_cart, true);
  assert.equal(fila.reached_checkout, false);
  assert.deepEqual(fila.utm, { source: "ig", medium: "social" });
  assert.deepEqual(
    Object.keys(fila).sort(),
    [
      "device", "id", "landing_path", "last_seen_at", "order_id", "page_views", "reached_cart", "reached_checkout", "referrer_host", "started_at", "store_id", "utm",
      "country_code", "region", "city", "latitude", "longitude", "source_type", "source_name", "landing_type", "product_views", "cart_items", "cart_updated_at", "checkout_at",
    ].sort(),
  );
});

test("la sesión de otra tienda no se toca y una caducada pide otra", async () => {
  const { db, tiendaAna, tiendaBeto } = await escenario();
  const s = randomUUID();
  await evento(db, tiendaAna, s);
  assert.equal(await evento(db, tiendaBeto, s), "expirada");
  const n = (await db.query<{ n: number }>("select page_views as n from public.storefront_sessions where id = $1", [s])).rows[0].n;
  assert.equal(n, 1);
  await db.query("update public.storefront_sessions set last_seen_at = now() - interval '31 minutes' where id = $1", [s]);
  assert.equal(await evento(db, tiendaAna, s), "expirada");
});

test("la API no lee sesiones ni registra eventos sin tienda", async () => {
  const { db, tiendaAna } = await escenario();
  await evento(db, tiendaAna, randomUUID());
  const leer = await falla(comoApi(db, tiendaAna, (tx) => tx.query("select id from public.storefront_sessions")));
  assert.match(leer, /permission denied/);
  const sinTienda = await falla(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      await tx.query("select public.registrar_evento_sesion(gen_random_uuid(), 'page_view', '{\"ruta\": \"/\"}')");
    }),
  );
  assert.match(sinTienda, /Clave no válida/);
  const tipo = await falla(evento(db, tiendaAna, randomUUID(), "compra_falsa"));
  assert.match(tipo, /Tipo de evento no válido/);
});

test("métricas: sesiones, en vivo, serie y aislamiento", async () => {
  const { db, ana, beto, tiendaAna, tiendaBeto } = await escenario();
  await evento(db, tiendaAna, randomUUID());
  await evento(db, tiendaAna, randomUUID());
  await evento(db, tiendaBeto, randomUUID());
  const m = await metricas(db, ana, tiendaAna);
  assert.equal(m.actual.sesiones, 2);
  assert.equal(m.en_vivo, 2);
  assert.equal(m.actual.pedidos, 0);
  assert.equal(m.serie.length, 1);
  assert.equal(m.serie[0].sesiones, 2);
  const ajena = await falla(metricas(db, beto, tiendaAna));
  assert.match(ajena, /Tienda no encontrada/);
  void tiendaBeto;
});

test("métricas: ventas netas de pedidos cobrados y conversión", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const sesion = randomUUID();
  await evento(db, tiendaAna, sesion);
  await evento(db, tiendaAna, randomUUID());
  const pagadoId = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, 'Taza', 'taza', 'active', false) returning id", [tiendaAna]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents, requires_shipping) values ($1, $2, 1000, false) returning id", [tiendaAna, p.rows[0].id]);
    const lineas = JSON.stringify([{ variant_id: v.rows[0].id, quantity: 1 }]);
    const pagado = await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, null, null, 'a@b.test', null, null, true, '', '{}') as id", [tiendaAna, lineas]);
    await tx.query("select public.crear_pedido_manual($1, $2, null, null, 'a@b.test', null, null, false, '', '{}')", [tiendaAna, lineas]);
    const cancelado = await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, null, null, 'a@b.test', null, null, true, '', '{}') as id", [tiendaAna, lineas]);
    await tx.query("select public.cancelar_pedido($1, 'customer', false, true)", [cancelado.rows[0].id]);
    await tx.query("select public.reembolsar_pedido($1, 250, false, '')", [pagado.rows[0].id]);
    return pagado.rows[0].id;
  });
  // El checkout de Stripe (bloque 6) enlazará así la sesión con su pedido.
  await db.query("update public.storefront_sessions set order_id = $2 where id = $1", [sesion, pagadoId]);
  const m = await metricas(db, ana, tiendaAna);
  assert.equal(m.actual.pedidos, 1);
  assert.equal(m.actual.ventas_cents, 750);
  assert.equal(m.actual.sesiones, 2);
  assert.equal(m.actual.sesiones_con_pedido, 1);
});

test("el rango de fechas tiene un máximo y un orden", async () => {
  const { db, ana, tiendaAna } = await escenario();
  assert.match(await falla(metricas(db, ana, tiendaAna, "2026-01-10", "2026-01-01")), /Rango de fechas no válido/);
  assert.match(await falla(metricas(db, ana, tiendaAna, "2024-01-01", "2026-01-01")), /Rango de fechas no válido/);
});

test("ubicación aproximada, fuente y página de destino se fijan con el primer evento", async () => {
  const { db, tiendaAna } = await escenario();
  const s = randomUUID();
  const ubicacion = { pais: "es", region: "CL", ciudad: "Segovia", lat: 40.9429, lon: -4.1088, ip: "1.2.3.4" };
  await evento(db, tiendaAna, s, "page_view", null, { ubicacion, fuente_tipo: "social", fuente_nombre: "Instagram", tipo_pagina: "product" });
  await evento(db, tiendaAna, s, "page_view", null, { ubicacion: { pais: "FR", ciudad: "París", lat: 48.85, lon: 2.35 }, fuente_tipo: "search" });
  const f = (await db.query<Record<string, unknown>>("select * from public.storefront_sessions where id = $1", [s])).rows[0];
  assert.equal(f.country_code, "ES");
  assert.equal(f.city, "Segovia");
  assert.equal(Number(f.latitude), 40.9);
  assert.equal(Number(f.longitude), -4.1);
  assert.equal(f.source_type, "social");
  assert.equal(f.source_name, "Instagram");
  assert.equal(f.landing_type, "product");
  // Valores fuera de lista caen en el valor por defecto; una coordenada suelta no se guarda.
  const t = randomUUID();
  await evento(db, tiendaAna, t, "page_view", null, { ubicacion: { pais: "España", lat: 40 }, fuente_tipo: "inventada", tipo_pagina: "x" });
  const g = (await db.query<Record<string, unknown>>("select * from public.storefront_sessions where id = $1", [t])).rows[0];
  assert.equal(g.country_code, null);
  assert.equal(g.latitude, null);
  assert.equal(g.source_type, "direct");
  assert.equal(g.landing_type, "other");
});

test("ninguna columna de ninguna tabla guarda una IP", async () => {
  const { db } = await escenario();
  const columnas = (
    await db.query<{ c: string }>("select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'")
  ).rows.map((r) => r.c);
  assert.deepEqual(columnas.filter((c) => /(^|[._])ip($|_)|ip_address|remote_addr|forwarded/i.test(c)), []);
});

type EnVivo = {
  visitantes: number;
  comportamiento: { carritos_activos: number; en_el_pago: number; compras: number };
  hoy: { sesiones: number };
  sesiones: ({ id: string; product_views: number; page_views: number } & Record<string, unknown>)[];
};

test("carrito, pago y compra: comportamiento de los últimos 10 minutos", async () => {
  const { db, ana, beto, tiendaAna } = await escenario();
  const navega = randomUUID();
  const carrito = randomUUID();
  const vaciado = randomUUID();
  const pagando = randomUUID();
  await evento(db, tiendaAna, navega, "product_viewed");
  await evento(db, tiendaAna, carrito, "cart_updated", null, { articulos: 2 });
  await evento(db, tiendaAna, vaciado, "cart_updated", null, { articulos: 1 });
  await evento(db, tiendaAna, vaciado, "cart_updated", null, { articulos: 0 });
  await evento(db, tiendaAna, pagando, "cart_updated", null, { articulos: 3 });
  await evento(db, tiendaAna, pagando, "checkout_started");
  assert.match(await falla(evento(db, tiendaAna, randomUUID(), "cart_updated")), /número de artículos/);

  const vivo = await comoUsuario(db, ana, async (tx) => (await tx.query<{ r: EnVivo }>("select public.en_vivo_panel($1) as r", [tiendaAna])).rows[0].r);
  assert.equal(vivo.visitantes, 4);
  assert.deepEqual(vivo.comportamiento, { carritos_activos: 1, en_el_pago: 1, compras: 0 });
  assert.equal(vivo.hoy.sesiones, 4);
  const fila = vivo.sesiones.find((x) => x.id === navega)!;
  assert.equal(fila.product_views, 1);
  assert.equal(fila.page_views, 1);
  // Lo que sale hacia el panel no lleva referente completo, UTM ni nada que identifique.
  assert.deepEqual(Object.keys(fila).sort(), [
    "cart_items", "city", "compro", "country_code", "device", "id", "landing_path", "landing_type", "last_seen_at",
    "page_views", "product_views", "reached_checkout", "source_name", "source_type", "started_at",
  ]);

  await db.query("update public.storefront_sessions set last_seen_at = now() - interval '11 minutes' where id = $1", [pagando]);
  const despues = await comoUsuario(db, ana, async (tx) => (await tx.query<{ r: EnVivo }>("select public.en_vivo_panel($1) as r", [tiendaAna])).rows[0].r);
  assert.equal(despues.comportamiento.en_el_pago, 0);
  assert.equal(despues.visitantes, 3);
  assert.match(await falla(comoUsuario(db, beto, (tx) => tx.query("select public.en_vivo_panel($1)", [tiendaAna]))), /Tienda no encontrada/);
});

test("en vivo: los pedidos de hoy salen en el mapa donde estaba su sesión", async () => {
  const { db, ana, tiendaAna } = await escenario();
  const conPedido = randomUUID();
  const cancelada = randomUUID();
  await evento(db, tiendaAna, conPedido, "page_view", null, { ubicacion: { pais: "CO", ciudad: "Bogotá", lat: 4.71, lon: -74.07 } });
  await evento(db, tiendaAna, cancelada, "page_view", null, { ubicacion: { pais: "MX", ciudad: "Puebla", lat: 19.04, lon: -98.2 } });
  const [p1, p2] = await comoUsuario(db, ana, async (tx) => {
    const p = await tx.query<{ id: string }>("insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, 'Taza', 'taza', 'active', false) returning id", [tiendaAna]);
    const v = await tx.query<{ id: string }>("insert into public.product_variants (store_id, product_id, price_cents, requires_shipping) values ($1, $2, 1000, false) returning id", [tiendaAna, p.rows[0].id]);
    const lineas = JSON.stringify([{ variant_id: v.rows[0].id, quantity: 1 }]);
    const crear = async () => (await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, null, null, 'a@b.test', null, null, true, '', '{}') as id", [tiendaAna, lineas])).rows[0].id;
    return [await crear(), await crear()];
  });
  await comoUsuario(db, ana, (tx) => tx.query("select public.cancelar_pedido($1, 'customer', false, true)", [p2]));
  await db.query("update public.storefront_sessions set order_id = $2 where id = $1", [conPedido, p1]);
  await db.query("update public.storefront_sessions set order_id = $2 where id = $1", [cancelada, p2]);
  const vivo = await comoUsuario(db, ana, async (tx) => (await tx.query<{ r: { puntos_pedidos: unknown[] } }>("select public.en_vivo_panel($1) as r", [tiendaAna])).rows[0].r);
  assert.deepEqual(vivo.puntos_pedidos, [{ lat: 4.7, lon: -74.1, ciudad: "Bogotá", pais: "CO", n: 1 }]);
});
