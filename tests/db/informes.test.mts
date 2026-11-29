import assert from "node:assert/strict";
import { test } from "node:test";
import { comoUsuario, crearBase, crearUsuario } from "./base.mts";
import { cohortes } from "../../src/lib/informes/cohortes.ts";
import { ejecutar, esquemaConsulta, type ConsultaEntrada } from "../../src/lib/informes/motor.ts";

/**
 * Datos sembrados (zona Europe/Madrid, noviembre de 2026):
 *  P1 · 10-nov 10:00 · Ana (nuevo) · 2 × Taza (10 €, coste 4 €) + 1 × Camiseta S (20 €) · envío 5 € · ES · pagado
 *  P2 · 12-nov 18:00 · Ana (habitual) · 1 × Taza · impuestos añadidos 2,10 € · FR · preparado a las 5 h
 *  P3 · 12-nov · cancelado (3 × Camiseta)   P4 · 20-nov · de prueba (1 × Taza)
 *  Reembolso de 15 € de P1 el 15-nov.   P0 · 5-oct · sin cliente · 1 × Camiseta M (periodo anterior)
 */
async function escenario() {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const crearTienda = (u: string, slug: string) =>
    comoUsuario(db, u, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda($1, $1) as id", [slug])).rows[0].id);
  const tienda = await crearTienda(ana, "tienda-ana");
  await crearTienda(beto, "tienda-beto");

  const q1 = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0]?.id;
  const taza = await q1("insert into public.products (store_id, title, handle, status, tracks_inventory, product_type, vendor) values ($1, 'Taza', 'taza', 'active', false, 'Menaje', 'Barro') returning id", [tienda]);
  const vTaza = await q1("insert into public.product_variants (store_id, product_id, price_cents, cost_cents, requires_shipping) values ($1, $2, 1000, 400, false) returning id", [tienda, taza]);
  const camiseta = await q1("insert into public.products (store_id, title, handle, status, tracks_inventory) values ($1, 'Camiseta', 'camiseta', 'active', false) returning id", [tienda]);
  const vS = await q1("insert into public.product_variants (store_id, product_id, title, price_cents, requires_shipping) values ($1, $2, 'S', 2000, false) returning id", [tienda, camiseta]);
  const vM = await q1("insert into public.product_variants (store_id, product_id, title, price_cents, requires_shipping, position) values ($1, $2, 'M', 2000, false, 1) returning id", [tienda, camiseta]);
  const clienteAna = await q1("insert into public.customers (store_id, email, first_name) values ($1, 'ana.cliente@ejemplo.test', 'Ana') returning id", [tienda]);
  const clienteBeto = await q1("insert into public.customers (store_id, email, first_name, email_marketing_state) values ($1, 'beto.cliente@ejemplo.test', 'Beto', 'subscribed') returning id", [tienda]);

  const pedido = (lineas: object[], cliente: string | null) =>
    comoUsuario(db, ana, async (tx) =>
      (await tx.query<{ id: string }>("select public.crear_pedido_manual($1, $2, null, $3, 'x@ejemplo.test', null, null, true, '', '{}') as id", [tienda, JSON.stringify(lineas), cliente])).rows[0].id,
    );
  const p0 = await pedido([{ variant_id: vM, quantity: 1 }], null);
  const p1 = await pedido([{ variant_id: vTaza, quantity: 2 }, { variant_id: vS, quantity: 1 }], clienteAna);
  const p2 = await pedido([{ variant_id: vTaza, quantity: 1 }], clienteAna);
  const p3 = await pedido([{ variant_id: vS, quantity: 3 }], null);
  const p4 = await pedido([{ variant_id: vTaza, quantity: 1 }], null);

  const fijar = (id: string, cuando: string, extra = "") => db.query(`update public.orders set processed_at = $2::timestamptz ${extra} where id = $1`, [id, cuando]);
  await fijar(p0, "2026-10-05T12:00:00+02:00");
  await fijar(p1, "2026-11-10T10:00:00+01:00", ", shipping_cents = 500, total_cents = 4500, shipping_address = '{\"country_code\": \"ES\"}'");
  await fijar(p2, "2026-11-12T18:00:00+01:00", ", tax_cents = 210, taxes_included = false, total_cents = 1210, fulfillment_status = 'fulfilled', shipping_address = '{\"country_code\": \"FR\"}'");
  await fijar(p3, "2026-11-12T19:00:00+01:00", ", cancelled_at = now(), cancel_reason = 'customer'");
  await fijar(p4, "2026-11-20T12:00:00+01:00", ", test = true");
  await db.query("insert into public.fulfillments (store_id, order_id, created_at) values ($1, $2, '2026-11-12T23:00:00+01:00')", [tienda, p2]);
  await db.query("insert into public.refunds (store_id, order_id, amount_cents, processed_at) values ($1, $2, 1500, '2026-11-15T09:00:00+01:00')", [tienda, p1]);

  // Clientes: Ana dada de alta el 1-nov con 2 pedidos; Beto el 20-nov sin pedidos.
  await db.query("update public.customers set created_at = '2026-11-01T09:00:00+01:00', orders_count = 2, amount_spent_cents = 5710 where id = $1", [clienteAna]);
  await db.query("update public.customers set created_at = '2026-11-20T09:00:00+01:00', orders_count = 0, amount_spent_cents = 0 where id = $1", [clienteBeto]);

  // Sesiones de noviembre.
  const sesion = (cuando: string, campos: string) =>
    db.query(`insert into public.storefront_sessions (id, store_id, started_at, last_seen_at, ${campos.split("|")[0]}) values (gen_random_uuid(), $1, $2, $2, ${campos.split("|")[1]})`, [tienda, cuando]);
  await sesion("2026-11-10T09:50:00+01:00", "source_type, page_views, reached_cart, reached_checkout, order_id, device, country_code|'search', 4, true, true, '" + p1 + "', 'mobile', 'ES'");
  await sesion("2026-11-11T10:00:00+01:00", "source_type, source_name, page_views, reached_cart, device, country_code|'social', 'Instagram', 3, true, 'mobile', 'ES'");
  await sesion("2026-11-11T11:00:00+01:00", "source_type, source_name, page_views, device, country_code|'social', 'Instagram', 1, 'desktop', 'MX'");
  await sesion("2026-11-25T11:00:00+01:00", "source_type, page_views, device|'direct', 2, 'tablet'");

  // Inventario: dos ajustes manuales de la taza el 5-nov.
  const ubicacion = await q1("select id from public.inventory_locations where store_id = $1", [tienda]);
  for (const delta of [10, -3]) {
    await db.query("insert into public.inventory_adjustments (store_id, variant_id, location_id, delta, reason, created_at) values ($1, $2, $3, $4, 'manual', '2026-11-05T10:00:00+01:00')", [tienda, vTaza, ubicacion, delta]);
  }

  const informe = (usuario: string, entrada: ConsultaEntrada) =>
    comoUsuario(db, usuario, (tx) =>
      ejecutar(esquemaConsulta.parse(entrada), { tienda, zona: "Europe/Madrid" }, async (sql, p) => (await tx.query<Record<string, unknown>>(sql, p)).rows),
    );
  return { db, ana, beto, informe };
}

type Escenario = Awaited<ReturnType<typeof escenario>>;
let compartido: Promise<Escenario> | null = null;
const datos = () => (compartido ??= escenario());

const NOV = { desde: "2026-11-01", hasta: "2026-11-30" };
const metricas = (r: { columnas: { id: string; tipo: string }[]; totales: (number | null)[] }) =>
  Object.fromEntries(r.columnas.filter((c) => c.tipo === "metrica").map((c, i) => [c.id, r.totales[i]]));

test("ventas: cada métrica contra los datos sembrados", async () => {
  const { ana, informe } = await datos();
  const todas = ["ventas_brutas", "descuentos", "devoluciones", "ventas_netas", "envio", "impuestos", "ventas_totales", "pedidos", "articulos_vendidos", "valor_medio_pedido", "coste", "margen_bruto", "margen_porcentaje"];
  const r = await informe(ana, { conjunto: "ventas", metricas: todas, ...NOV });
  assert.deepEqual(metricas(r), {
    ventas_brutas: 5000,
    descuentos: 0,
    devoluciones: -1500,
    ventas_netas: 3500,
    envio: 500,
    impuestos: 210,
    ventas_totales: 4210, // 3500 + 500 + 210 (añadidos)
    pedidos: 2,
    articulos_vendidos: 4,
    valor_medio_pedido: 2500,
    coste: 1200, // 3 tazas × 4 €
    margen_bruto: 1800, // 3000 − 1200 (la camiseta no tiene coste)
    margen_porcentaje: 0.6,
  });
});

test("ventas por producto, cliente y país", async () => {
  const { ana, informe } = await datos();
  const porProducto = await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas", "articulos_vendidos"], dimensiones: ["producto"], ...NOV });
  assert.deepEqual(
    porProducto.filas.map((f) => [f.dimensiones[0].etiqueta, ...f.valores]),
    [
      ["Taza", 3000, 3],
      ["Camiseta", 2000, 1],
      ["Envío, impuestos y devoluciones", 0, 0],
    ],
  );
  const porCliente = await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas"], dimensiones: ["tipo_cliente"], ...NOV });
  assert.deepEqual(porCliente.filas.map((f) => [f.dimensiones[0].etiqueta, f.valores[0]]), [["Nuevo", 4000], ["Habitual", 1000]]);
  const porPais = await informe(ana, { conjunto: "ventas", metricas: ["ventas_totales"], dimensiones: ["pais_envio"], orden: { campo: "pais_envio", dir: "asc" }, ...NOV });
  assert.deepEqual(porPais.filas.map((f) => [f.dimensiones[0].valor, f.valores[0]]), [["ES", 3000], ["FR", 1210]]);
});

test("serie diaria con huecos a cero y comparación alineada por posición", async () => {
  const { ana, informe } = await datos();
  const r = await informe(ana, { conjunto: "ventas", metricas: ["ventas_totales", "valor_medio_pedido"], dimensiones: ["dia"], comparar: "periodo_anterior", ...NOV });
  assert.equal(r.filas.length, 30);
  const dia = (d: string) => r.filas.find((f) => f.dimensiones[0].valor === d)!;
  assert.deepEqual(dia("2026-11-10").valores, [4500, 4000]);
  assert.deepEqual(dia("2026-11-12").valores, [1210, 1000]);
  assert.deepEqual(dia("2026-11-15").valores, [-1500, null]); // un reembolso solo no es un pedido
  assert.deepEqual(dia("2026-11-01").valores, [0, null]);
  assert.deepEqual(r.comparacion, { desde: "2026-10-02", hasta: "2026-10-31" });
  // El 5 de octubre es el 4.º día del periodo anterior → se compara con el 4 de noviembre.
  assert.deepEqual(dia("2026-11-04").comparacion, [2000, 2000]);
  assert.equal(dia("2026-11-04").dimensionesComparacion?.[0].valor, "2026-10-05");
  assert.deepEqual(r.totalesComparacion, [2000, 2000]);
  assert.equal(r.filas.reduce((a, f) => a + (f.valores[0] ?? 0), 0), r.totales[0]);
});

test("filtros: contiene escapado, es / no es y vacío", async () => {
  const { ana, informe } = await datos();
  const t = async (filtros: ConsultaEntrada["filtros"]) => (await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas"], filtros, ...NOV })).totales[0];
  assert.equal(await t([{ dimension: "producto", operador: "contiene", valores: ["taz"] }]), 3000);
  assert.equal(await t([{ dimension: "producto", operador: "contiene", valores: ["x' or 1=1 --"] }]), 0);
  assert.equal(await t([{ dimension: "producto", operador: "contiene", valores: ["%"] }]), 0);
  assert.equal(await t([{ dimension: "tipo_cliente", operador: "es", valores: ["habitual"] }]), 1000);
  assert.equal(await t([{ dimension: "pais_envio", operador: "no_es", valores: ["FR"] }]), 4000);
  const envio = await informe(ana, { conjunto: "ventas", metricas: ["envio", "devoluciones"], filtros: [{ dimension: "producto", operador: "vacio" }], ...NOV });
  assert.deepEqual(envio.totales, [500, -1500]);
});

test("pedidos: recuentos, cancelación, artículos y tiempo de preparación", async () => {
  const { ana, informe } = await datos();
  const todas = ["pedidos", "pedidos_cancelados", "tasa_cancelacion", "pedidos_preparados", "articulos_pedidos", "articulos_por_pedido", "valor_medio_pedido", "horas_hasta_preparar"];
  const m = metricas(await informe(ana, { conjunto: "pedidos", metricas: todas, ...NOV }));
  assert.deepEqual({ ...m, tasa_cancelacion: Number(m.tasa_cancelacion?.toFixed(4)) }, {
    pedidos: 2,
    pedidos_cancelados: 1,
    tasa_cancelacion: 0.3333,
    pedidos_preparados: 1,
    articulos_pedidos: 4,
    articulos_por_pedido: 2,
    valor_medio_pedido: 2855,
    horas_hasta_preparar: 5,
  });
});

test("sesiones: embudo, rebote y fuentes", async () => {
  const { ana, informe } = await datos();
  const todas = ["sesiones", "paginas_vistas", "paginas_por_sesion", "tasa_rebote", "sesiones_con_carrito", "sesiones_en_pago", "sesiones_con_compra", "tasa_carrito", "tasa_pago", "tasa_conversion"];
  assert.deepEqual(metricas(await informe(ana, { conjunto: "sesiones", metricas: todas, ...NOV })), {
    sesiones: 4,
    paginas_vistas: 10,
    paginas_por_sesion: 2.5,
    tasa_rebote: 0.25,
    sesiones_con_carrito: 2,
    sesiones_en_pago: 1,
    sesiones_con_compra: 1,
    tasa_carrito: 0.5,
    tasa_pago: 0.25,
    tasa_conversion: 0.25,
  });
  const fuentes = await informe(ana, { conjunto: "sesiones", metricas: ["sesiones"], dimensiones: ["fuente", "nombre_fuente"], ...NOV });
  assert.deepEqual(fuentes.filas.map((f) => [...f.dimensiones.map((d) => d.etiqueta), f.valores[0]]), [
    ["Redes sociales", "Instagram", 2],
    // Empate: por el código de la fuente (direct < search).
    ["Directo", "Directo", 1],
    ["Buscador", "Directo", 1],
  ]);
  assert.equal(fuentes.truncado, false);
});

test("clientes e inventario", async () => {
  const { ana, informe } = await datos();
  assert.deepEqual(
    metricas(await informe(ana, { conjunto: "clientes", metricas: ["clientes", "clientes_con_pedido", "clientes_recurrentes", "tasa_repeticion", "gasto_total", "gasto_medio", "suscritos_email"], ...NOV })),
    { clientes: 2, clientes_con_pedido: 1, clientes_recurrentes: 1, tasa_repeticion: 1, gasto_total: 5710, gasto_medio: 5710, suscritos_email: 1 },
  );
  const inv = await informe(ana, { conjunto: "inventario", metricas: ["movimientos", "unidades_netas", "entradas", "salidas"], dimensiones: ["producto", "motivo"], ...NOV });
  assert.deepEqual(inv.filas.map((f) => [...f.dimensiones.map((d) => d.etiqueta), ...f.valores]), [["Taza", "Ajuste manual", 2, 7, 10, 3]]);
});

test("límite, orden y dimensiones de tiempo agregadas", async () => {
  const { ana, informe } = await datos();
  const uno = await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas"], dimensiones: ["producto"], limite: 1, ...NOV });
  assert.equal(uno.filas.length, 1);
  assert.equal(uno.truncado, true);
  assert.equal(uno.totales[0], 5000); // los totales no dependen del límite
  const porHora = await informe(ana, { conjunto: "ventas", metricas: ["pedidos"], dimensiones: ["hora_del_dia"], orden: { campo: "pedidos", dir: "desc" }, ...NOV });
  assert.equal(porHora.filas.length, 24);
  assert.deepEqual(porHora.filas.slice(0, 2).map((f) => f.dimensiones[0].valor).sort(), ["10", "18"]);
  const porSemana = await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas"], dimensiones: ["semana"], ...NOV });
  assert.deepEqual(porSemana.filas.map((f) => f.dimensiones[0].valor), ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);
  assert.equal(porSemana.filas[2].valores[0], 5000);
});

test("aislamiento: otra persona no ve los datos de la tienda aunque la pida", async () => {
  const { beto, informe } = await datos();
  const r = await informe(beto, { conjunto: "ventas", metricas: ["ventas_brutas", "pedidos"], dimensiones: ["producto"], ...NOV });
  assert.deepEqual(r.totales, [0, 0]);
  assert.deepEqual(r.filas, []);
  const s = await informe(beto, { conjunto: "sesiones", metricas: ["sesiones"], ...NOV });
  assert.deepEqual(s.totales, [0]);
});

test("ventas: clientes habituales, impuestos añadidos y fuente de la venta", async () => {
  const { db, ana, informe } = await datos();
  const m = metricas(await informe(ana, { conjunto: "ventas", metricas: ["clientes", "clientes_habituales", "tasa_clientes_habituales", "impuestos_anadidos"], ...NOV }));
  // Ana compra dos veces en noviembre: un cliente, habitual por su segundo pedido.
  assert.deepEqual(m, { clientes: 1, clientes_habituales: 1, tasa_clientes_habituales: 1, impuestos_anadidos: 210 });
  // La venta P1 vino de la sesión del buscador (su order_id lo enlaza).
  const porFuente = await informe(ana, { conjunto: "ventas", metricas: ["ventas_brutas"], dimensiones: ["fuente"], ...NOV });
  assert.deepEqual(porFuente.filas.map((f) => [f.dimensiones[0].etiqueta, f.valores[0]]), [["Buscador", 4000], ["Sin sesión medida", 1000]]);
  void db;
});

test("cohortes: mes de la primera compra y recompras de los meses siguientes", async () => {
  const db = await crearBase();
  const ana = await crearUsuario(db, "ana@ejemplo.test");
  const tienda = await comoUsuario(db, ana, async (tx) => (await tx.query<{ id: string }>("select public.crear_tienda('tienda-cohortes', 'tienda-cohortes') as id")).rows[0].id);
  const cliente = async (email: string) => (await db.query<{ id: string }>("insert into public.customers (store_id, email) values ($1, $2) returning id", [tienda, email])).rows[0].id;
  let n = 0;
  const pedido = (c: string | null, cuando: string, extra = "") =>
    db.query(`insert into public.orders (store_id, number, name, currency, subtotal_cents, total_cents, taxes_included, customer_id, processed_at ${extra ? ", cancelled_at" : ""})
      values ($1, $2, $3, 'EUR', 100, 100, true, $4, $5 ${extra ? ", now()" : ""})`, [tienda, ++n, `#${n}`, c, cuando]);
  const [a, b, c, d] = [await cliente("a@x.test"), await cliente("b@x.test"), await cliente("c@x.test"), await cliente("d@x.test")];
  await pedido(a, "2026-09-05T10:00:00+02:00"); // cohorte sept
  await pedido(a, "2026-09-20T10:00:00+02:00"); // mismo mes: no cuenta dos veces
  await pedido(a, "2026-11-02T10:00:00+01:00"); // vuelve en el mes 2
  await pedido(b, "2026-09-30T23:30:00+02:00"); // cohorte sept (hora de Madrid)
  await pedido(b, "2026-10-15T10:00:00+02:00"); // vuelve en el mes 1
  await pedido(c, "2026-10-01T00:30:00+02:00"); // cohorte oct: en UTC aún sería septiembre
  await pedido(d, "2026-08-10T10:00:00+02:00"); // cohorte agosto: fuera del periodo
  await pedido(d, "2026-10-10T10:00:00+02:00");
  await pedido(c, "2026-11-10T10:00:00+01:00", "cancelado"); // cancelado: no cuenta
  await pedido(null, "2026-09-10T10:00:00+02:00"); // sin cliente: no cuenta

  const r = await comoUsuario(db, ana, (tx) =>
    cohortes({ desde: "2026-09-01", hasta: "2026-11-30" }, { tienda, zona: "Europe/Madrid" }, async (sql, p) => (await tx.query<Record<string, unknown>>(sql, p)).rows),
  );
  assert.equal(r.maxMeses, 3);
  assert.deepEqual(
    r.cohortes.map((x) => [x.mes, x.clientes, x.meses.map((m) => m.clientes)]),
    [
      ["2026-09", 2, [2, 1, 1]],
      ["2026-10", 1, [1, 0]],
    ],
  );
  assert.equal(r.cohortes[0].meses[1].tasa, 0.5);
  // Otra persona no ve nada.
  const beto = await crearUsuario(db, "beto@ejemplo.test");
  const ajeno = await comoUsuario(db, beto, (tx) =>
    cohortes({ desde: "2026-09-01", hasta: "2026-11-30" }, { tienda, zona: "Europe/Madrid" }, async (sql, p) => (await tx.query<Record<string, unknown>>(sql, p)).rows),
  );
  assert.deepEqual(ajeno.cohortes, []);
});

test("Clientes RFM: puntuaciones, segmento y gasto neto de reembolsos, hasta el final del periodo", async () => {
  const { ana, beto, informe } = await datos();
  // Ana: P1 (45 € − 15 € reembolsados) + P2 (12,10 €); su último pedido, el 12-nov (18 días antes del 30).
  const r = await informe(ana, { conjunto: "rfm", metricas: ["clientes", "pedidos", "gasto", "dias_desde_ultimo"], dimensiones: ["cliente", "segmento", "puntuacion"], ...NOV, comparar: "no" });
  assert.equal(r.filas.length, 1);
  const [cliente, segmento, puntuacion] = r.filas[0].dimensiones;
  assert.equal(cliente.etiqueta, "Ana · ana.cliente@ejemplo.test");
  // R 5 (≤ 30 días), F 2 (2 pedidos), M 3 (única clienta: rango medio). FM = 3 → «Prometedores».
  assert.equal(puntuacion.valor, "523");
  assert.equal(segmento.etiqueta, "Prometedores");
  assert.deepEqual(r.filas[0].valores, [1, 2, 4210, 18]);

  // Medido hasta el 15-nov, el último pedido está a 3 días; la recencia no mira el futuro.
  const antes = await informe(ana, { conjunto: "rfm", metricas: ["dias_desde_ultimo"], dimensiones: [], desde: "2026-11-01", hasta: "2026-11-15", comparar: "no" });
  assert.equal(antes.totales[0], 3);
  // Medido hasta el 11-nov solo cuenta P1.
  const dia11 = await informe(ana, { conjunto: "rfm", metricas: ["pedidos"], dimensiones: [], desde: "2026-11-01", hasta: "2026-11-11", comparar: "no" });
  assert.equal(dia11.totales[0], 1);

  // Otra tienda no ve a nadie.
  const ajena = await informe(beto, { conjunto: "rfm", metricas: ["clientes"], dimensiones: [], ...NOV, comparar: "no" });
  assert.equal(ajena.totales[0], 0);
});

test("la regla de segmentos RFM del SQL coincide con la de la cuadrícula", async () => {
  const { db } = await datos();
  const { REGLA_SEGMENTO_RFM } = await import("../../src/lib/informes/registro.ts");
  const { segmentoRfm } = await import("../../src/lib/informes/avanzadas.ts");
  const filas = (await db.query<{ r: number; fm: number; s: string }>(`select r, fm, ${REGLA_SEGMENTO_RFM} as s from generate_series(1, 5) r, generate_series(1, 5) fm`)).rows;
  assert.equal(filas.length, 25);
  for (const f of filas) assert.equal(f.s, segmentoRfm(f.r, f.fm), `R${f.r} FM${f.fm}`);
});
