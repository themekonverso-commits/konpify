/**
 * Tienda «pruebas-reparto» en PRODUCCIÓN: una tienda aparte para probar el reparto sin tocar ninguna
 * tienda real. Se puede lanzar varias veces: solo crea lo que falte y añade un pedido de prueba nuevo.
 *
 *   node scripts/reparto/tienda-pruebas.mts            # prepara la tienda (sin pedidos nuevos)
 *   node scripts/reparto/tienda-pruebas.mts --pedido   # además crea un pedido de prueba y lo asigna
 *   … --pedido --pagado     # el pedido nace ya pagado (como los de tarjeta)
 *   … --pedido --efectivo   # contra entrega: «paga con 20» y su cambio
 *   … --pedido --repartidor 2   # lo asigna al repartidor de prueba 2 (por defecto, el 1)
 *   … --reasignar 1014 --repartidor 2   # pasa un pedido que ya existe a otro repartidor
 *   node scripts/reparto/tienda-pruebas.mts --emisor https://xxx.clerk.accounts.dev --origenes https://app.ejemplo,http://localhost:3096
 *                                                      # guarda los datos de Clerk de la app (Configuración › Repartidores)
 *
 * Actúa como el dueño de la tienda indicada en --como (por defecto «banana's»), con las mismas funciones
 * que usa el panel. La clave «App de reparto» se guarda en ~/.config/konpify/pruebas-reparto-app (600) y
 * nunca se imprime. Los pedidos quedan marcados como de prueba (orders.test) y con la etiqueta «test».
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

const RAIZ = new URL("../../", import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(join(RAIZ, ".env.produccion.local"), "utf8").split("\n").flatMap((l) => {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
    return m ? [[m[1], m[2].replace(/^"(.*)"$/, "$1")]] : [];
  }),
);
const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL_UNPOOLED en .env.produccion.local.");
const como = process.argv.includes("--como") ? process.argv[process.argv.indexOf("--como") + 1] : "banana's";
const opcion = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const emisor = opcion("--emisor")?.replace(/\/+$/, "") ?? null;
const origenes = (opcion("--origenes") ?? "").split(",").map((o) => o.trim()).filter(Boolean);
const ARCHIVO_CLAVE = join(homedir(), ".config", "konpify", "pruebas-reparto-app");
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

try {
  const [dueno] = await sql<{ user_id: string }[]>`
    select m.user_id from public.store_members m join public.stores s on s.id = m.store_id where s.name = ${como} and m.role = 'owner' limit 1`;
  if (!dueno) throw new Error(`No encuentro al dueño de la tienda «${como}».`);

  const r = await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: dueno.user_id, role: "authenticated" })}, true)`;
    await tx`set local role authenticated`;
    let [t] = await tx<{ id: string }[]>`select id from public.stores where slug = 'pruebas-reparto'`;
    const nueva = !t;
    if (!t) [t] = await tx<{ id: string }[]>`select public.crear_tienda('pruebas-reparto', 'pruebas-reparto') as id`;
    const tienda = t.id;

    let [v] = await tx<{ id: string }[]>`select id from public.product_variants where store_id = ${tienda} limit 1`;
    if (!v) {
      const [p] = await tx<{ id: string }[]>`insert into public.products (store_id, title, handle, status) values (${tienda}, 'Vaso de prueba (no preparar)', 'vaso-de-prueba', 'active') returning id`;
      [v] = await tx<{ id: string }[]>`insert into public.product_variants (store_id, product_id, price_cents) values (${tienda}, ${p.id}, 750) returning id`;
      const [u] = await tx<{ id: string }[]>`select id from public.inventory_locations where store_id = ${tienda} limit 1`;
      await tx`select public.ajustar_inventario(${v.id}, ${u.id}, 9999, 'initial')`;
    }
    let [tarifa] = await tx<{ id: string }[]>`select id from public.shipping_rates where store_id = ${tienda} and name = 'Domicilio'`;
    if (!tarifa) [tarifa] = await tx<{ id: string }[]>`insert into public.shipping_rates (store_id, name, price_cents, country_codes) values (${tienda}, 'Domicilio', 0, '{ES}') returning id`;

    // Emails de prueba de Clerk (+clerk_test): Clerk no acepta dominios .test.
    const repartidor = async (nombre: string, email: string) => {
      const [c] = await tx<{ id: string; email: string }[]>`select id, email from public.couriers where store_id = ${tienda} and name = ${nombre}`;
      if (c && c.email.toLowerCase() === email) return c.id;
      return (await tx<{ id: string }[]>`select public.guardar_repartidor(${tienda}, ${c?.id ?? null}, ${nombre}, null, ${email}, 'moto', true) as id`)[0].id;
    };
    const uno = await repartidor("Repartidor de prueba 1", "reparto1+clerk_test@example.com");
    const dos = await repartidor("Repartidor de prueba 2", "reparto2+clerk_test@example.com");
    const elegido = opcion("--repartidor") === "2" ? dos : uno;

    if (emisor) {
      // Punto de salida de prueba: el barrio de San Pablo (Sevilla), sin dirección concreta.
      await tx`select public.guardar_ajustes_reparto(${tienda}, 'aceptar', ${emisor}, ${`${emisor}/.well-known/jwks.json`}, ${origenes}::text[], 'Local de pruebas · San Pablo', 37.3989, -5.9585)`;
    }

    // Pago al repartidor por entrega, como en banana's (para probar «Ganancias»).
    await tx`select public.guardar_pago_repartidor(${tienda}, 299)`;

    let claveNueva = false;
    const [k] = await tx<{ id: string }[]>`select id from public.api_keys where store_id = ${tienda} and name = 'App de reparto (pruebas)' and revoked_at is null`;
    if (!k || !existsSync(ARCHIVO_CLAVE)) {
      if (k) await tx`select public.revocar_clave_api(${k.id})`;
      const clave = `kp_srv_${randomBytes(32).toString("base64url")}`;
      await tx`select public.crear_clave_api(${tienda}, 'server_reparto', 'App de reparto (pruebas)', ${clave.slice(0, 13)}, ${createHash("sha256").update(clave).digest("hex")})`;
      writeFileSync(ARCHIVO_CLAVE, clave, { mode: 0o600 });
      chmodSync(ARCHIVO_CLAVE, 0o600);
      claveNueva = true;
    }

    let pedido: { id: string; name: string } | null = null;
    let pedidoEfectivo: string | null = null;
    let entrega: string | null = null;
    if (process.argv.includes("--pedido")) {
      // Direcciones reales de Sevilla en barrios distintos, para que la ruta tenga sentido en el mapa.
      const DIRECCIONES = [
        ["Calle Feria 12", "Piso 1", "41003"], ["Calle San Jacinto 40", "2º B", "41010"], ["Avenida de la Buhaira 10", "Portal 2, 4º A", "41018"],
        ["Calle Asunción 30", "1º Izq", "41011"], ["Avenida de Kansas City 20", "Bajo", "41007"], ["Calle Luis Montoto 100", "3º C", "41018"],
      ];
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from public.orders where store_id = ${tienda}`;
      const [calle, piso, cp] = DIRECCIONES[n % DIRECCIONES.length];
      const envio = { first_name: "PRUEBA", last_name: "No preparar", address1: calle, address2: piso, city: "Sevilla", zip: cp, country_code: "ES" };
      const [o] = await tx<{ id: string }[]>`select public.crear_pedido_manual(${tienda}, ${JSON.stringify([{ variant_id: v.id, quantity: 1 }])}::text::jsonb, ${tarifa.id}, null, null, '+34600000000', ${JSON.stringify(envio)}::text::jsonb, ${process.argv.includes("--pagado")}, 'PEDIDO DE PRUEBA DE REPARTO · no preparar', '{test}') as id`;
      [pedido] = await tx<{ id: string; name: string }[]>`select id, name from public.orders where id = ${o.id}`;
      pedidoEfectivo = process.argv.includes("--efectivo") ? o.id : null;
      entrega = (await tx<{ id: string }[]>`select public.reparto_asignar(${o.id}, ${elegido}) as id`)[0].id;
    }
    const numero = opcion("--reasignar");
    if (numero) {
      const [o] = await tx<{ id: string; name: string }[]>`select id, name from public.orders where store_id = ${tienda} and number = ${Number(numero)}`;
      if (!o) throw new Error(`No hay pedido ${numero} en pruebas-reparto.`);
      pedido = o;
      entrega = (await tx<{ id: string }[]>`select public.reparto_asignar(${o.id}, ${elegido}) as id`)[0].id;
    }
    return { tienda, nueva, claveNueva, pedido, entrega, uno, pedidoEfectivo };
  });

  // Contra entrega, como los de la web de banana's: método y «paga con» en el propio pedido (solo esta tienda).
  if (r.pedidoEfectivo) {
    await sql`update public.orders set payment_method = 'cash_on_delivery',
      custom_attributes = ${JSON.stringify([{ key: "paga_con", value: "20" }, { key: "cambio", value: "12,50" }])}::text::jsonb
      where id = ${r.pedidoEfectivo} and store_id = ${r.tienda}`;
  }
  // Marcados como de prueba para que no cuenten en ninguna cifra (solo esta tienda).
  await sql`update public.orders set test = true where store_id = ${r.tienda} and not test`;
  const [n] = await sql<{ pedidos: number; repartidores: number; vivas: number }[]>`
    select (select count(*)::int from public.orders where store_id = ${r.tienda}) as pedidos,
           (select count(*)::int from public.couriers where store_id = ${r.tienda}) as repartidores,
           (select count(*)::int from public.deliveries where store_id = ${r.tienda} and status in ('asignada','aceptada','en_camino','en_destino')) as vivas`;
  console.log(`▲ pruebas-reparto ${r.nueva ? "creada" : "ya existía"} · ${n.repartidores} repartidores · ${n.pedidos} pedidos · ${n.vivas} entregas vivas`);
  console.log(`  clave «App de reparto»: ${r.claveNueva ? "nueva, guardada" : "sin cambios"} en ~/.config/konpify/pruebas-reparto-app`);
  if (emisor) console.log(`  Clerk guardado: ${emisor} · orígenes ${origenes.join(", ") || "(ninguno)"}`);
  if (process.argv.includes("--estado")) {
    const filas = await sql<{ name: string; delivery_status: string | null; financial_status: string; entrega: string | null }[]>`
      select o.name, o.delivery_status, o.financial_status,
             (select string_agg(d.status || ' (' || right(c.name, 1) || coalesce(', ' || d.collected_method, '') || coalesce(', ' || d.reject_reason, '') || coalesce(', ' || d.fail_reason, '') || ')', ' → ' order by d.assigned_at)
                from public.deliveries d join public.couriers c on c.id = d.courier_id where d.order_id = o.id) as entrega
      from public.orders o where o.store_id = ${r.tienda} order by o.number desc limit 8`;
    for (const f of filas) console.log(`  ${f.name} · pedido: ${f.delivery_status ?? "recibido"} · pago: ${f.financial_status} · entrega: ${f.entrega ?? "sin repartidor"}`);
  }
  if (r.pedido) console.log(`  pedido de prueba ${r.pedido.name} asignado · entrega ${r.entrega}`);
} finally {
  await sql.end();
}
